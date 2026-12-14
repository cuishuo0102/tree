import fs from 'node:fs/promises'
import path from 'node:path'
import { isValidTree } from '../src/mindmap/model.js'
import { FORMAT, SCHEMA_VERSION, normalizeDocument } from '../src/mindmap/schema.js'

const MAX_VERSIONS = 100

function countNodes(node) {
  return node.children.reduce((sum, child) => sum + countNodes(child), 1)
}

function pad(version) {
  return String(version).padStart(6, '0')
}

function httpError(status, message, code) {
  const error = new Error(message)
  error.status = status
  if (code) error.code = code
  return error
}

/**
 * 思维导图的文件存储：
 *   <dataDir>/mindmap.json          当前文档
 *   <dataDir>/versions/v000012.json 每个版本的快照
 *
 * 安全约定（重要）：文件解析失败时进入 unreadable 状态，写入一律拒绝，
 * 绝不拿空文档或示例数据覆盖用户的数据。
 */
export function createStore(dataDir) {
  const docPath = path.join(dataDir, 'mindmap.json')
  const versionsDir = path.join(dataDir, 'versions')

  let lock = Promise.resolve()
  function withLock(fn) {
    const result = lock.then(fn, fn)
    lock = result.then(
      () => {},
      () => {},
    )
    return result
  }

  const versionPath = (version) => path.join(versionsDir, `v${pad(version)}.json`)

  async function ensureDirs() {
    await fs.mkdir(versionsDir, { recursive: true })
  }

  async function writeAtomic(file, data) {
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
    await fs.rename(tmp, file)
  }

  /** 读取并归一化磁盘上的文档，不做任何写入 */
  async function inspect() {
    let text
    try {
      text = await fs.readFile(docPath, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return { status: 'empty' }
      return { status: 'unreadable', error: `无法读取文件：${error.message}` }
    }

    let raw
    try {
      raw = JSON.parse(text)
    } catch (error) {
      return { status: 'unreadable', error: `JSON 解析失败：${error.message}` }
    }

    try {
      return { status: 'ok', document: normalizeDocument(raw) }
    } catch (error) {
      return { status: 'unreadable', error: error.message }
    }
  }

  async function writeNewVersion(root, previousVersion) {
    if (!isValidTree(root)) {
      throw httpError(400, '节点树结构不合法', 'INVALID_TREE')
    }
    await ensureDirs()
    const document = {
      format: FORMAT,
      schemaVersion: SCHEMA_VERSION,
      version: (Number.isInteger(previousVersion) ? previousVersion : 0) + 1,
      updatedAt: new Date().toISOString(),
      root,
    }
    await writeAtomic(docPath, document)
    await writeAtomic(versionPath(document.version), document)
    await prune()
    return document
  }

  async function prune() {
    const files = (await fs.readdir(versionsDir))
      .filter((name) => /^v\d+\.json$/.test(name))
      .sort()
    const excess = files.length - MAX_VERSIONS
    for (let i = 0; i < excess; i += 1) {
      await fs.rm(path.join(versionsDir, files[i]), { force: true })
    }
  }

  /** 读取当前文档：'empty' | 'unreadable' | 'ok' */
  function load() {
    return withLock(inspect)
  }

  async function doSave(root) {
    const state = await inspect()

    if (state.status === 'unreadable') {
      throw httpError(
        409,
        `当前数据文件无法解析，已拒绝写入以免覆盖你的数据：${state.error}`,
        'DATA_UNREADABLE',
      )
    }

    if (state.status === 'ok') {
      if (JSON.stringify(state.document.root) === JSON.stringify(root)) {
        return state.document
      }
      return writeNewVersion(root, state.document.version)
    }

    return writeNewVersion(root, 0)
  }

  function save(root) {
    return withLock(() => doSave(root))
  }

  async function readVersion(version) {
    try {
      const raw = JSON.parse(await fs.readFile(versionPath(version), 'utf8'))
      return normalizeDocument(raw)
    } catch {
      return null
    }
  }

  async function listVersions() {
    await ensureDirs()
    const files = (await fs.readdir(versionsDir)).filter((name) => name.endsWith('.json'))
    const items = []
    for (const name of files) {
      try {
        const raw = JSON.parse(await fs.readFile(path.join(versionsDir, name), 'utf8'))
        const document = normalizeDocument(raw)
        items.push({
          version: document.version,
          updatedAt: document.updatedAt,
          nodeCount: countNodes(document.root),
        })
      } catch (error) {
        items.push({
          version: Number(name.replace(/\D/g, '')) || 0,
          updatedAt: null,
          nodeCount: null,
          unreadable: true,
          error: error.message,
        })
      }
    }
    items.sort((a, b) => b.version - a.version)
    return items
  }

  /** 把某个历史版本的内容恢复为最新版本（历史不丢） */
  async function restore(version) {
    return withLock(async () => {
      const snapshot = await readVersion(version)
      if (!snapshot) {
        throw httpError(404, `版本 v${version} 不存在或无法解析`, 'VERSION_NOT_FOUND')
      }
      const document = await doSave(snapshot.root)
      return { document, restoredFrom: snapshot.version }
    })
  }

  return {
    docPath,
    versionsDir,
    load,
    save,
    listVersions,
    readVersion,
    restore,
    schemaVersion: SCHEMA_VERSION,
  }
}

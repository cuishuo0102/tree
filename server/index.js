import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import { createStore } from './storage.js'
import { createSettings } from './settings.js'
import { activateMany, hideManaged, initEditorWindows } from './editors.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const distDir = path.join(rootDir, 'dist')
const dataDir = process.env.MM_DATA_DIR
  ? path.resolve(process.env.MM_DATA_DIR)
  : path.join(rootDir, 'data')
const PORT = Number(process.env.PORT) || 3001
const HOST = process.env.HOST || '127.0.0.1'

const store = createStore(dataDir)
const settings = createSettings(dataDir)
initEditorWindows(dataDir)

function resolveTargetPath(input) {
  const raw = String(input || '').trim()
  if (!raw) {
    const error = new Error('代码位置不能为空')
    error.status = 400
    throw error
  }
  const expanded = raw === '~' || raw.startsWith('~/') ? path.join(os.homedir(), raw.slice(1)) : raw
  return path.resolve(expanded)
}
const app = express()
app.use(express.json({ limit: '8mb' }))

const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'tree-api',
    dataDir,
    schemaVersion: store.schemaVersion,
    time: new Date().toISOString(),
  })
})

/**
 * 读取当前文档。
 * - 文件不存在：{ document: null }
 * - 解析失败：409，客户端进入只读，避免覆盖真实数据
 */
app.get(
  '/api/document',
  wrap(async (_req, res) => {
    const state = await store.load()
    if (state.status === 'empty') {
      res.json({ document: null, schemaVersion: store.schemaVersion })
      return
    }
    if (state.status === 'unreadable') {
      res.status(409).json({
        error: state.error,
        code: 'DATA_UNREADABLE',
        schemaVersion: store.schemaVersion,
      })
      return
    }
    res.json({ document: state.document, schemaVersion: store.schemaVersion })
  }),
)

/** 保存文档（内容有变化时生成新版本） */
app.put(
  '/api/document',
  wrap(async (req, res) => {
    const root = req.body?.root
    if (!root) {
      res.status(400).json({ error: '缺少 root 字段' })
      return
    }
    const document = await store.save(root)
    res.json({ document })
  }),
)

/** 版本列表（新→旧） */
app.get(
  '/api/versions',
  wrap(async (_req, res) => {
    res.json({ versions: await store.listVersions() })
  }),
)

/** 单个版本内容 */
app.get(
  '/api/versions/:version',
  wrap(async (req, res) => {
    const version = Number(req.params.version)
    const document = await store.readVersion(version)
    if (!document) {
      res.status(404).json({ error: `版本 v${version} 不存在` })
      return
    }
    res.json({ document })
  }),
)

/** 恢复某个版本（会生成一个新版本，历史保留） */
app.post(
  '/api/versions/:version/restore',
  wrap(async (req, res) => {
    const version = Number(req.params.version)
    const { document, restoredFrom } = await store.restore(version)
    res.json({ document, restoredFrom })
  }),
)

/** 设置：可选的编辑器 + 当前选择 */
app.get(
  '/api/settings',
  wrap(async (_req, res) => {
    res.json({
      settings: { editor: await settings.getEditor() },
      editors: settings.detectEditors(),
    })
  }),
)

app.put(
  '/api/settings',
  wrap(async (req, res) => {
    const editorId = req.body?.editor?.id ?? req.body?.editorId
    const saved = await settings.saveEditor(editorId)
    res.json({ settings: { editor: await settings.getEditor() }, saved })
  }),
)

/** 在编辑器中打开节点对应的代码位置，并摆到剩余屏幕区域 */
app.post(
  '/api/editor/open',
  wrap(async (req, res) => {
    const targetPath = resolveTargetPath(req.body?.path)
    let stat
    try {
      stat = fs.statSync(targetPath)
    } catch {
      res.status(404).json({ error: `路径不存在：${targetPath}`, code: 'PATH_NOT_FOUND' })
      return
    }
    const editor = await settings.getEditor()
    if (!editor) {
      res.status(409).json({
        error: '还没有选择本地代码编辑器，请先在设置里选择',
        code: 'EDITOR_NOT_CONFIGURED',
      })
      return
    }
    const kind = stat.isDirectory() ? 'dir' : 'file'
    const results = await activateMany({
      editor,
      items: [{ path: targetPath, rect: req.body?.rect }],
    })
    const result = results[0]
    if (!result?.ok) {
      res.json({
        ok: false,
        warning: result?.error || '打开失败',
        editor: editor.label,
        path: targetPath,
        kind,
      })
      return
    }
    res.json({
      ok: true,
      mode: 'focus',
      editor: editor.label,
      title: result.title,
      path: targetPath,
      kind,
    })
  }),
)

/** 组激活节点：按布局一次性打开所有子节点 */
app.post(
  '/api/editor/open-group',
  wrap(async (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : []
    if (!items.length) {
      res.status(400).json({ error: '没有可打开的子节点' })
      return
    }
    const editor = await settings.getEditor()
    if (!editor) {
      res.status(409).json({
        error: '还没有选择本地代码编辑器，请先在设置里选择',
        code: 'EDITOR_NOT_CONFIGURED',
      })
      return
    }

    const targets = []
    const errors = []
    for (const item of items) {
      try {
        const targetPath = resolveTargetPath(item?.path)
        fs.statSync(targetPath)
        targets.push({ path: targetPath, rect: item?.rect })
      } catch (error) {
        errors.push({ path: item?.path, error: error.message })
      }
    }
    if (!targets.length) {
      res.status(400).json({ error: '子节点的代码位置都无效', errors })
      return
    }

    const results = await activateMany({ editor, items: targets })
    res.json({ ok: true, results, errors })
  }),
)

app.post(
  '/api/editor/hide',
  wrap(async (_req, res) => {
    const editor = await settings.getEditor()
    const result = await hideManaged(editor)
    res.json(result)
  }),
)

app.use('/api', (_req, res) => {
  res.status(404).json({ error: '接口不存在' })
})

// 若已执行 pnpm build，则同时托管静态产物
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir))
  app.get('*', (_req, res) => res.sendFile(path.join(distDir, 'index.html')))
}

app.use((error, _req, res, _next) => {
  console.error('[api]', error)
  res.status(error.status || 500).json({ error: error.message || '服务器内部错误' })
})

app.listen(PORT, HOST, () => {
  console.log(`[api] http://${HOST}:${PORT}  (data: ${dataDir})`)
})

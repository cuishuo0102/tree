import { isValidTree } from './model.js'

export const FORMAT = 'tree-mindmap'

/**
 * 数据格式版本号：只作为文件里的标记，方便以后识别旧数据。
 * 结构真的变了的时候，由开发侧（我）在改代码前先把 data/ 里的 JSON 迁移好，
 * 不在运行时代码里做版本迁移。
 */
export const SCHEMA_VERSION = 1

/**
 * 把各种来源的 JSON 归一化成文档结构，兼容：
 * 1) { format, schemaVersion, version, updatedAt, root }
 * 2) 早期 localStorage 结构 { root, selectedId }
 * 3) 裸树节点 { id, text, children }
 */
export function normalizeDocument(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('数据为空或不是 JSON 对象')
  }

  const root = 'root' in raw ? raw.root : raw
  if (!isValidTree(root)) {
    throw new Error('文件不是有效的思维导图数据（缺少合法的 root 节点树）')
  }

  return {
    format: FORMAT,
    schemaVersion: SCHEMA_VERSION,
    version: Number.isInteger(raw.version) && raw.version > 0 ? raw.version : 0,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    root,
  }
}

export function migrateDocument(raw) {
  return normalizeDocument(raw)
}

export function buildDocument(root, version = 0) {
  return {
    format: FORMAT,
    schemaVersion: SCHEMA_VERSION,
    version,
    updatedAt: new Date().toISOString(),
    root,
  }
}

export function nodeCount(node) {
  return node.children.reduce((sum, child) => sum + 1 + nodeCount(child), 0)
}

export function countAllNodes(node) {
  return 1 + nodeCount(node)
}

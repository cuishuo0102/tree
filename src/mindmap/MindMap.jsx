import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  cloneTree,
  cloneTreeWithNewIds,
  createDemoTree,
  createNode,
  findNode,
  findParent,
  removeNode,
  updateNode,
} from './model.js'
import { computeLayout } from './layout.js'
import { api } from './api.js'
import { buildDocument, countAllNodes, migrateDocument } from './schema.js'
import VersionPanel from './VersionPanel.jsx'
import SettingsPanel from './SettingsPanel.jsx'
import NodeContextMenu from './NodeContextMenu.jsx'
import LayoutConfigModal from './LayoutConfigModal.jsx'
import { computeRestRect, splitRects } from './screen.js'
import './mindmap.css'

const LEGACY_KEY = 'tree-mindmap-v1'
const HISTORY_LIMIT = 50
const MIN_ZOOM = 0.3
const MAX_ZOOM = 2

function readLegacyRoot() {
  try {
    const raw = localStorage.getItem(LEGACY_KEY)
    if (!raw) return null
    return migrateDocument(JSON.parse(raw)).root
  } catch {
    return null
  }
}

function formatClock(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('zh-CN', { hour12: false })
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

const INITIAL_ROOT = createDemoTree()

export default function MindMap() {
  const [doc, setDoc] = useState({ root: INITIAL_ROOT, selectedId: INITIAL_ROOT.id, past: [], future: [] })
  const [editingId, setEditingId] = useState(null)
  const [clipboard, setClipboard] = useState(null)
  const [view, setView] = useState({ x: 0, y: 0, zoom: 1 })
  const [dragging, setDragging] = useState(false)
  const [meta, setMeta] = useState({
    ready: false,
    status: 'loading',
    version: 0,
    updatedAt: null,
    saveState: 'idle',
    error: '',
  })
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState('node')
  const [editors, setEditors] = useState([])
  const [editorSettings, setEditorSettings] = useState(null)
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [contextMenu, setContextMenu] = useState(null)
  const [pathPrompt, setPathPrompt] = useState(null)
  const [layoutPrompt, setLayoutPrompt] = useState(null)
  const [versions, setVersions] = useState([])
  const [versionsLoading, setVersionsLoading] = useState(false)
  const [toast, setToast] = useState('')

  const metaRef = useRef(meta)
  useEffect(() => {
    metaRef.current = meta
  }, [meta])

  const viewportRef = useRef(null)
  const dragRef = useRef(null)
  const didFitRef = useRef(false)
  const savedSignatureRef = useRef('')
  const importRef = useRef(null)
  const toastTimerRef = useRef(null)
  const openedKeyRef = useRef(null)

  const layout = useMemo(() => computeLayout(doc.root), [doc.root])
  const selectedId = doc.selectedId
  const selectedNode = useMemo(
    () => (selectedId ? findNode(doc.root, selectedId) : null),
    [doc.root, selectedId],
  )

  const notify = useCallback((message) => {
    setToast(message)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToast(''), 3200)
  }, [])

  const replaceDoc = useCallback((root, nextSelectedId) => {
    setDoc({
      root,
      selectedId: nextSelectedId || root.id,
      past: [],
      future: [],
    })
  }, [])

  // 本地备份（服务器不可用时仍保留内容）
  useEffect(() => {
    try {
      localStorage.setItem(LEGACY_KEY, JSON.stringify({ root: doc.root, selectedId: doc.selectedId }))
    } catch {
      // 忽略配额/隐私模式错误
    }
  }, [doc.root, doc.selectedId])

  // ---------- 与服务器同步 ----------

  const loadVersions = useCallback(async () => {
    setVersionsLoading(true)
    try {
      const { versions: list } = await api.listVersions()
      setVersions(list)
    } catch {
      setVersions([])
    } finally {
      setVersionsLoading(false)
    }
  }, [])

  const persist = useCallback(async (root, { force = false } = {}) => {
    if (metaRef.current.status === 'locked' || metaRef.current.status === 'offline') return
    const signature = JSON.stringify(root)
    if (!force && signature === savedSignatureRef.current) return
    setMeta((prev) => ({ ...prev, saveState: 'saving' }))
    try {
      const { document } = await api.saveDocument(root)
      savedSignatureRef.current = signature
      setMeta((prev) => ({
        ...prev,
        status: 'ready',
        version: document.version,
        updatedAt: document.updatedAt,
        saveState: 'saved',
        error: '',
      }))
    } catch (error) {
      setMeta((prev) => ({ ...prev, saveState: 'error', error: error.message }))
    }
  }, [])

  // 启动：从服务器读取文档
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const { document } = await api.getDocument()
        if (!alive) return
        if (document) {
          const migrated = migrateDocument(document)
          savedSignatureRef.current = JSON.stringify(migrated.root)
          replaceDoc(migrated.root)
          setMeta({
            ready: true,
            status: 'ready',
            version: migrated.version,
            updatedAt: migrated.updatedAt,
            saveState: 'saved',
            error: '',
          })
          return
        }
        const root = readLegacyRoot() || createDemoTree()
        savedSignatureRef.current = JSON.stringify(root)
        replaceDoc(root)
        setMeta((prev) => ({ ...prev, ready: true, status: 'ready' }))
        const { document: created } = await api.saveDocument(root)
        if (!alive) return
        setMeta((prev) => ({
          ...prev,
          version: created.version,
          updatedAt: created.updatedAt,
          saveState: 'saved',
        }))
      } catch (error) {
        if (!alive) return
        if (error.code === 'DATA_UNREADABLE') {
          const fallback = readLegacyRoot() || INITIAL_ROOT
          savedSignatureRef.current = JSON.stringify(fallback)
          replaceDoc(fallback)
          setMeta({
            ready: true,
            status: 'locked',
            version: 0,
            updatedAt: null,
            saveState: 'idle',
            error: error.message,
          })
          notify('数据文件无法解析，已进入只读模式（不会覆盖原文件）')
          return
        }
        const root = readLegacyRoot() || INITIAL_ROOT
        savedSignatureRef.current = JSON.stringify(root)
        replaceDoc(root)
        setMeta({
          ready: true,
          status: 'offline',
          version: 0,
          updatedAt: null,
          saveState: 'idle',
          error: error.message,
        })
      }
    })()
    return () => {
      alive = false
    }
  }, [replaceDoc])

  // 读取设置（本地代码编辑器）
  useEffect(() => {
    let alive = true
    api
      .getSettings()
      .then((data) => {
        if (!alive) return
        setEditors(data.editors || [])
        setEditorSettings(data.settings?.editor ?? null)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  // 自动保存（防抖，内容未变则跳过）
  useEffect(() => {
    if (!meta.ready || meta.status !== 'ready') return undefined
    if (JSON.stringify(doc.root) === savedSignatureRef.current) return undefined
    const timer = setTimeout(() => {
      persist(doc.root)
    }, 1000)
    return () => clearTimeout(timer)
  }, [doc.root, meta.ready, meta.status, persist])

  useEffect(() => {
    if (versionsOpen) loadVersions()
  }, [versionsOpen, loadVersions, meta.version])

  const restoreVersion = useCallback(
    async (version) => {
      try {
        const { document } = await api.restoreVersion(version)
        savedSignatureRef.current = JSON.stringify(document.root)
        replaceDoc(document.root)
        setMeta((prev) => ({
          ...prev,
          version: document.version,
          updatedAt: document.updatedAt,
          saveState: 'saved',
          error: '',
        }))
        notify(`已恢复 v${version} 的内容，并生成新版本 v${document.version}`)
      } catch (error) {
        notify(`恢复失败：${error.message}`)
      }
    },
    [notify, replaceDoc],
  )

  const saveNow = useCallback(
    (event) => {
      event?.preventDefault?.()
      if (meta.status === 'locked') {
        notify('数据文件无法读取，当前为只读模式，未写入任何内容')
        return
      }
      if (meta.status === 'offline') {
        notify('服务器未连接，已保存到本地缓存')
        return
      }
      persist(doc.root, { force: true }).then(() => notify('已保存'))
    },
    [doc.root, meta.status, notify, persist],
  )

  const exportJson = useCallback(() => {
    const payload = buildDocument(doc.root, meta.version)
    const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `mindmap-v${meta.version || 0}.json`
    link.click()
    URL.revokeObjectURL(url)
    notify(`已导出 mindmap-v${meta.version || 0}.json`)
  }, [doc.root, meta.version, notify])

  const openImport = useCallback(() => {
    importRef.current?.click()
  }, [])

  const handleImport = useCallback(
    async (event) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return
      if (meta.status === 'locked') {
        notify('数据文件无法读取，当前为只读模式，导入已取消')
        return
      }
      try {
        const text = await file.text()
        const migrated = migrateDocument(JSON.parse(text))
        replaceDoc(migrated.root)
        if (meta.status === 'offline') {
          savedSignatureRef.current = ''
          notify(`已导入 ${file.name}（本地模式，未上传）`)
          return
        }
        await persist(migrated.root, { force: true })
        notify(`已导入 ${file.name} · ${countAllNodes(migrated.root)} 个节点`)
      } catch (error) {
        notify(`导入失败：${error.message}`)
      }
    },
    [meta.status, notify, persist, replaceDoc],
  )

  // ---------- 结构操作 ----------

  const commit = useCallback((producer) => {
    setDoc((prev) => {
      const next = producer(prev)
      if (!next || next.root === prev.root) return prev
      return {
        root: next.root,
        selectedId: next.selectedId ?? prev.selectedId,
        past: [...prev.past.slice(-(HISTORY_LIMIT - 1)), { root: prev.root, selectedId: prev.selectedId }],
        future: [],
      }
    })
  }, [])

  const select = useCallback((id) => {
    setDoc((prev) => (prev.selectedId === id ? prev : { ...prev, selectedId: id }))
  }, [])

  const addChild = useCallback(
    (parentId) => {
      const target = parentId || doc.selectedId || doc.root.id
      const targetNode = findNode(doc.root, target)
      if (targetNode?.type === 'code') {
        notify('本地代码节点是叶子节点，不能再加子节点')
        return
      }
      const child = createNode('新节点')
      commit((prev) => ({
        root: updateNode(prev.root, target, (node) => ({
          ...node,
          collapsed: false,
          children: [...node.children, child],
        })),
        selectedId: child.id,
      }))
      setEditingId(child.id)
    },
    [commit, doc.root, doc.root.id, doc.selectedId, notify],
  )

  const addSibling = useCallback(
    (siblingId) => {
      const target = siblingId || doc.selectedId
      if (!target || target === doc.root.id) {
        addChild(doc.root.id)
        return
      }
      const sibling = createNode('新节点')
      commit((prev) => {
        const parent = findParent(prev.root, target)
        if (!parent) return null
        const index = parent.children.findIndex((child) => child.id === target)
        return {
          root: updateNode(prev.root, parent.id, (node) => {
            const children = [...node.children]
            children.splice(index + 1, 0, sibling)
            return { ...node, collapsed: false, children }
          }),
          selectedId: sibling.id,
        }
      })
      setEditingId(sibling.id)
    },
    [addChild, commit, doc.root.id, doc.selectedId],
  )

  const removeSubtree = useCallback(
    (targetId) => {
      const target = targetId || doc.selectedId
      if (!target || target === doc.root.id) return
      const parent = findParent(doc.root, target)
      commit((prev) => {
        if (target === prev.root.id) return null
        const next = removeNode(prev.root, target)
        if (!next) return null
        return { root: next, selectedId: parent ? parent.id : next.id }
      })
    },
    [commit, doc.root, doc.selectedId],
  )

  const renameNode = useCallback(
    (id, text) => {
      const value = text.trim() || '未命名'
      commit((prev) => ({
        root: updateNode(prev.root, id, (node) => (node.text === value ? node : { ...node, text: value })),
      }))
    },
    [commit],
  )

  const toggleCollapse = useCallback(
    (targetId) => {
      const target = targetId || doc.selectedId
      if (!target) return
      commit((prev) => ({
        root: updateNode(prev.root, target, (node) =>
          node.children.length ? { ...node, collapsed: !node.collapsed } : node,
        ),
      }))
    },
    [commit, doc.selectedId],
  )

  // ---------- 复制 / 剪切 / 粘贴 ----------

  const copyNode = useCallback(
    (targetId) => {
      const target = targetId || doc.selectedId
      if (!target) return
      const node = findNode(doc.root, target)
      if (!node) return
      setClipboard({ node: cloneTree(node), mode: 'copy' })
    },
    [doc.root, doc.selectedId],
  )

  const cutNode = useCallback(
    (targetId) => {
      const target = targetId || doc.selectedId
      if (!target || target === doc.root.id) return
      const node = findNode(doc.root, target)
      if (!node) return
      setClipboard({ node: cloneTree(node), mode: 'cut' })
      removeSubtree(target)
    },
    [doc.root, doc.selectedId, removeSubtree],
  )

  const pasteNode = useCallback(
    (parentId) => {
      if (!clipboard) return
      const target = parentId || doc.selectedId || doc.root.id
      const targetNode = findNode(doc.root, target)
      if (!targetNode) return
      if (targetNode.type === 'code') {
        notify('本地代码节点是叶子节点，不能粘贴子节点')
        return
      }
      const clone = cloneTreeWithNewIds(clipboard.node)
      commit((prev) => ({
        root: updateNode(prev.root, target, (node) => ({
          ...node,
          collapsed: false,
          children: [...node.children, clone],
        })),
        selectedId: clone.id,
      }))
      setClipboard((prev) => (prev && prev.mode === 'cut' ? null : prev))
    },
    [clipboard, commit, doc.root, doc.selectedId, notify],
  )

  // ---------- 节点类型 / 本地代码 ----------

  const openCodeNode = useCallback(
    async (node) => {
      const rect = computeRestRect()
      try {
        const result = await api.openEditor({ path: node.path, rect })
        if (result.warning) notify(result.warning)
        else if (rect?.fallback) notify(`已在 ${result.editor} 中打开：${result.path}（浏览器占满屏幕，按整屏摆放）`)
        else notify(`已在 ${result.editor} 中打开：${result.path}`)
      } catch (error) {
        if (error.code === 'EDITOR_NOT_CONFIGURED') {
          setSettingsTab('node')
          setSettingsOpen(true)
          notify('请先在「节点设置」里选择本地代码编辑器')
          return
        }
        notify(`打开失败：${error.message}`)
      }
    },
    [notify],
  )

  const openGroupNode = useCallback(
    async (node) => {
      const children = (node.children || []).filter((child) => child.type === 'code' && child.path)
      if (!children.length) {
        notify('这个组里还没有可打开的本地代码子节点')
        return
      }
      const rest = computeRestRect()
      const weights = children.map((child) => {
        const saved = Number(node.layout?.weights?.[child.id])
        return saved > 0 ? saved : 1
      })
      const rects = splitRects(rest, node.layout?.direction === 'column' ? 'column' : 'row', weights)
      const items = children.map((child, index) => ({
        path: child.path,
        rect: rects[index] || null,
      }))
      try {
        const result = await api.openGroup(items)
        const failed =
          (result.errors?.length || 0) + (result.results || []).filter((r) => !r.ok).length
        const opened = (result.results || []).filter((r) => r.ok).length
        notify(
          `已按布局打开 ${opened} 个窗口${failed ? `，${failed} 个失败` : ''}${rest?.fallback ? '（浏览器占满屏幕，按整屏切分）' : ''}`,
        )
      } catch (error) {
        if (error.code === 'EDITOR_NOT_CONFIGURED') {
          setSettingsTab('node')
          setSettingsOpen(true)
          notify('请先在「节点设置」里选择本地代码编辑器')
          return
        }
        notify(`打开失败：${error.message}`)
      }
    },
    [notify],
  )

  const saveEditorSetting = useCallback(
    async (editorId) => {
      setSettingsSaving(true)
      try {
        const data = await api.saveEditor(editorId)
        setEditorSettings(data.settings?.editor ?? null)
        notify(`已保存编辑器：${data.settings?.editor?.label ?? ''}`)
      } catch (error) {
        notify(`保存失败：${error.message}`)
      } finally {
        setSettingsSaving(false)
      }
    },
    [notify],
  )

  const openContextMenu = useCallback(
    (event, nodeId) => {
      event.preventDefault()
      event.stopPropagation()
      select(nodeId)
      setContextMenu({ x: event.clientX, y: event.clientY, nodeId })
    },
    [select],
  )

  const changeNodeType = useCallback(
    (nodeId, type) => {
      setContextMenu(null)
      if (type === 'text') {
        commit((prev) => ({
          root: updateNode(prev.root, nodeId, (node) => {
            const next = { ...node, type: 'text' }
            delete next.path
            return next
          }),
        }))
        return
      }
      if (type === 'group') {
        commit((prev) => ({
          root: updateNode(prev.root, nodeId, (node) => {
            const next = { ...node, type: 'group' }
            delete next.path
            if (!next.layout) next.layout = { direction: 'row', weights: {} }
            return next
          }),
        }))
        return
      }
      if (!editorSettings) {
        setSettingsTab('node')
        setSettingsOpen(true)
        notify('还没有配置本地代码编辑器，请先选择')
        return
      }
      const node = findNode(doc.root, nodeId)
      if (node && node.children.length > 0) {
        notify('本地代码节点是叶子节点：请先移走或删除它的子节点')
        return
      }
      setPathPrompt({ nodeId, value: node?.path || '' })
    },
    [commit, doc.root, editorSettings, notify],
  )

  const confirmPath = useCallback(() => {
    const value = pathPrompt?.value?.trim()
    if (!value) {
      notify('代码位置不能为空')
      return
    }
    const { nodeId } = pathPrompt
    commit((prev) => ({
      root: updateNode(prev.root, nodeId, (node) => ({ ...node, type: 'code', path: value })),
      selectedId: nodeId,
    }))
    setPathPrompt(null)
  }, [commit, notify, pathPrompt])

  // 选中本地代码节点 → 打开编辑器；选中其他节点 → 隐藏编辑器
  useEffect(() => {
    const node = doc.selectedId ? findNode(doc.root, doc.selectedId) : null

    if (node?.type === 'code' && node.path) {
      const key = `code|${node.id}|${node.path}`
      if (openedKeyRef.current === key) return
      openedKeyRef.current = key
      openCodeNode(node)
      return
    }

    // 组节点由点击触发（右键配置布局时不应启动窗口）
    if (node?.type === 'group') return

    if (openedKeyRef.current) {
      openedKeyRef.current = null
      api.hideEditor().catch(() => {})
    }
  }, [doc.selectedId, doc.root, openCodeNode])

  // ---------- 历史 ----------

  const undo = useCallback(() => {
    setDoc((prev) => {
      if (!prev.past.length) return prev
      const entry = prev.past[prev.past.length - 1]
      return {
        root: entry.root,
        selectedId: entry.selectedId,
        past: prev.past.slice(0, -1),
        future: [{ root: prev.root, selectedId: prev.selectedId }, ...prev.future].slice(0, HISTORY_LIMIT),
      }
    })
    setEditingId(null)
  }, [])

  const redo = useCallback(() => {
    setDoc((prev) => {
      if (!prev.future.length) return prev
      const [entry, ...rest] = prev.future
      return {
        root: entry.root,
        selectedId: entry.selectedId,
        past: [...prev.past, { root: prev.root, selectedId: prev.selectedId }].slice(-HISTORY_LIMIT),
        future: rest,
      }
    })
    setEditingId(null)
  }, [])

  const fitView = useCallback(() => {
    const el = viewportRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const zoom = clamp(
      Math.min((rect.width - 80) / layout.width, (rect.height - 80) / layout.height),
      MIN_ZOOM,
      1,
    )
    setView({
      zoom,
      x: (rect.width - layout.width * zoom) / 2,
      y: (rect.height - layout.height * zoom) / 2,
    })
  }, [layout.height, layout.width])

  // ---------- 键盘 ----------

  const navigate = useCallback(
    (key) => {
      const id = doc.selectedId || doc.root.id
      const node = findNode(doc.root, id)
      if (!node) return

      if (key === 'ArrowLeft') {
        const parent = findParent(doc.root, id)
        if (parent) select(parent.id)
        return
      }
      if (key === 'ArrowRight') {
        if (!node.children.length) return
        if (node.collapsed) {
          toggleCollapse(id)
          return
        }
        select(node.children[0].id)
        return
      }
      const parent = findParent(doc.root, id)
      if (!parent) return
      const index = parent.children.findIndex((child) => child.id === id)
      const next = key === 'ArrowDown' ? index + 1 : index - 1
      if (next >= 0 && next < parent.children.length) select(parent.children[next].id)
    },
    [doc.root, doc.selectedId, select, toggleCollapse],
  )

  useEffect(() => {
    function onKeyDown(event) {
      if (editingId) return
      const target = event.target
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return
      }
      const mod = event.metaKey || event.ctrlKey
      const key = event.key

      if (mod && (key === 's' || key === 'S')) {
        saveNow(event)
        return
      }
      if (mod && (key === 'e' || key === 'E')) {
        event.preventDefault()
        exportJson()
        return
      }
      if (mod && (key === 'o' || key === 'O')) {
        event.preventDefault()
        openImport()
        return
      }
      if (mod && key === '0') {
        event.preventDefault()
        fitView()
        return
      }
      if (mod && (key === 'c' || key === 'C')) {
        event.preventDefault()
        copyNode()
        return
      }
      if (mod && (key === 'x' || key === 'X')) {
        event.preventDefault()
        cutNode()
        return
      }
      if (mod && (key === 'v' || key === 'V')) {
        event.preventDefault()
        pasteNode()
        return
      }
      if (mod && (key === 'z' || key === 'Z')) {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
        return
      }
      if (mod && (key === 'y' || key === 'Y')) {
        event.preventDefault()
        redo()
        return
      }
      if (key === 'Tab') {
        event.preventDefault()
        addChild()
        return
      }
      if (key === 'Enter') {
        event.preventDefault()
        addSibling()
        return
      }
      if (key === 'F2') {
        event.preventDefault()
        if (doc.selectedId) setEditingId(doc.selectedId)
        return
      }
      if (key === 'Delete' || key === 'Backspace') {
        event.preventDefault()
        removeSubtree()
        return
      }
      if (key === ' ') {
        event.preventDefault()
        toggleCollapse()
        return
      }
      if (key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null)
          return
        }
        if (layoutPrompt) {
          setLayoutPrompt(null)
          return
        }
        if (pathPrompt) {
          setPathPrompt(null)
          return
        }
        if (settingsOpen) {
          setSettingsOpen(false)
          return
        }
        if (versionsOpen) {
          setVersionsOpen(false)
          return
        }
        setEditingId(null)
        select(doc.root.id)
        return
      }
      if (key.startsWith('Arrow')) {
        event.preventDefault()
        navigate(key)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    addChild,
    addSibling,
    contextMenu,
    copyNode,
    cutNode,
    doc.root.id,
    doc.selectedId,
    editingId,
    exportJson,
    openImport,
    pasteNode,
    redo,
    removeSubtree,
    saveNow,
    select,
    settingsOpen,
    toggleCollapse,
    undo,
    versionsOpen,
    navigate,
    fitView,
    pathPrompt,
    layoutPrompt,
  ])

  // ---------- 视图：缩放 / 平移 ----------


  useEffect(() => {
    if (didFitRef.current) return
    didFitRef.current = true
    fitView()
  }, [fitView])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return undefined
    function onWheel(event) {
      event.preventDefault()
      const rect = el.getBoundingClientRect()
      if (event.ctrlKey || event.metaKey) {
        const px = event.clientX - rect.left
        const py = event.clientY - rect.top
        setView((prev) => {
          const zoom = clamp(prev.zoom * Math.pow(1.0016, -event.deltaY), MIN_ZOOM, MAX_ZOOM)
          const k = zoom / prev.zoom
          return { zoom, x: px - (px - prev.x) * k, y: py - (py - prev.y) * k }
        })
      } else {
        setView((prev) => ({ ...prev, x: prev.x - event.deltaX, y: prev.y - event.deltaY }))
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  function onPointerDown(event) {
    if (event.button !== 0) return
    if (event.target.closest('.mm-node')) return
    dragRef.current = { startX: event.clientX, startY: event.clientY, originX: view.x, originY: view.y }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  function onPointerMove(event) {
    const drag = dragRef.current
    if (!drag) return
    setView((prev) => ({
      ...prev,
      x: drag.originX + (event.clientX - drag.startX),
      y: drag.originY + (event.clientY - drag.startY),
    }))
  }

  function endDrag(event) {
    if (!dragRef.current) return
    dragRef.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  function onDoubleClick(event) {
    if (event.target.closest('.mm-node')) return
    fitView()
  }

  // ---------- 渲染 ----------

  const { nodes, edges, width, height } = layout

  const statusLabel = (() => {
    if (!meta.ready) return '加载中'
    if (meta.status === 'locked') return '数据无法读取 · 只读'
    if (meta.status === 'offline') return '离线 · 本地'
    if (meta.saveState === 'saving') return '保存中…'
    if (meta.saveState === 'error') return '保存失败'
    return `v${meta.version} · 已保存 ${formatClock(meta.updatedAt)}`
  })()

  const statusTone =
    meta.status === 'offline' || meta.status === 'locked' || meta.saveState === 'error'
      ? 'error'
      : meta.saveState === 'saving'
        ? 'saving'
        : 'saved'

  return (
    <div className="mm-app">
      <div className="mm-body">
        <div
          ref={viewportRef}
          className={`mm-viewport${dragging ? ' is-dragging' : ''}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={onDoubleClick}
        >
          <div
            className="mm-canvas"
            style={{
              width,
              height,
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
            }}
          >
            <svg className="mm-edges" width={width} height={height} aria-hidden="true">
              {edges.map((edge) => (
                <path key={edge.id} d={edge.d} />
              ))}
            </svg>

            {nodes.map((node) => {
              const isRoot = node.depth === 0
              const isSelected = node.id === selectedId
              const isEditing = node.id === editingId
              return (
                <div
                  key={node.id}
                  className={[
                    'mm-node',
                    isRoot ? 'is-root' : '',
                    isSelected ? 'is-selected' : '',
                    node.collapsed && node.hasChildren ? 'is-collapsed' : '',
                    node.type === 'code' ? 'is-code' : '',
                    node.type === 'group' ? 'is-group' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{ left: node.x, top: node.y, width: node.w, height: node.h }}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation()
                    const alreadySelected = selectedId === node.id
                    select(node.id)
                    if (node.type === 'group') {
                      const real = findNode(doc.root, node.id)
                      if (real) {
                        openedKeyRef.current = `group|${node.id}`
                        openGroupNode(real)
                      }
                    } else if (node.type === 'code' && alreadySelected) {
                      // 再次点击已选中的代码节点：重新聚焦它的窗口
                      const real = findNode(doc.root, node.id)
                      if (real) openCodeNode(real)
                    }
                  }}
                  onDoubleClick={() => setEditingId(node.id)}
                  onContextMenu={(event) => openContextMenu(event, node.id)}
                  title={node.type === 'code' && node.path ? `${node.text}\n${node.path}` : node.text}
                >
                  {isEditing ? (
                    <input
                      className="mm-input"
                      defaultValue={node.text}
                      ref={(el) => {
                        if (el && document.activeElement !== el) {
                          el.focus()
                          el.select()
                        }
                      }}
                      onKeyDown={(event) => {
                        event.stopPropagation()
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          event.currentTarget.blur()
                        }
                        if (event.key === 'Escape') {
                          event.preventDefault()
                          event.currentTarget.value = node.text
                          event.currentTarget.blur()
                        }
                      }}
                      onBlur={(event) => {
                        renameNode(node.id, event.currentTarget.value)
                        setEditingId(null)
                      }}
                    />
                  ) : (
                    <span className="mm-label">{node.text}</span>
                  )}

                  {node.hasChildren && (
                    <button
                      type="button"
                      className="mm-toggle"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation()
                        toggleCollapse(node.id)
                      }}
                      title={node.collapsed ? '展开子节点' : '折叠子节点'}
                    >
                      {node.collapsed ? `+${node.hiddenCount}` : '−'}
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          <button
            type="button"
            className={`mm-chip is-${statusTone}`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => {
              setSettingsOpen(false)
              setVersionsOpen((open) => !open)
            }}
            title="版本历史 · 每次保存生成一个版本"
          >
            <span className="mm-chip-dot" />
            {statusLabel}
          </button>

          <button
            type="button"
            className="mm-gear"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => {
              setVersionsOpen(false)
              setSettingsOpen((open) => !open)
            }}
            title="设置"
            aria-label="设置"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3.1" />
              <path d="M19.5 14.8a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.41 1z" />
            </svg>
          </button>

          {toast && <div className="mm-toast">{toast}</div>}

          <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={handleImport} />
        </div>

        <SettingsPanel
          open={settingsOpen}
          activeTab={settingsTab}
          onSelectTab={setSettingsTab}
          onClose={() => setSettingsOpen(false)}
          editors={editors}
          editor={editorSettings}
          saving={settingsSaving}
          onSaveEditor={saveEditorSetting}
        />

        <VersionPanel
          open={versionsOpen}
          versions={versions}
          currentVersion={meta.version}
          loading={versionsLoading}
          onClose={() => setVersionsOpen(false)}
          onRestore={restoreVersion}
        />
      </div>

      {contextMenu && (
        <NodeContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          node={findNode(doc.root, contextMenu.nodeId)}
          onEdit={() => {
            setEditingId(contextMenu.nodeId)
            setContextMenu(null)
          }}
          onEditPath={() => {
            const node = findNode(doc.root, contextMenu.nodeId)
            setPathPrompt({ nodeId: contextMenu.nodeId, value: node?.path || '' })
            setContextMenu(null)
          }}
          onChangeType={(type) => changeNodeType(contextMenu.nodeId, type)}
          onLayoutConfig={() => {
            setLayoutPrompt({ nodeId: contextMenu.nodeId })
            setContextMenu(null)
          }}
          onDelete={() => {
            removeSubtree(contextMenu.nodeId)
            setContextMenu(null)
          }}
          onClose={() => setContextMenu(null)}
        />
      )}

      {layoutPrompt && findNode(doc.root, layoutPrompt.nodeId) && (
        <LayoutConfigModal
          node={findNode(doc.root, layoutPrompt.nodeId)}
          restRect={computeRestRect()}
          onClose={() => setLayoutPrompt(null)}
          onSave={(layout) => {
            commit((prev) => ({
              root: updateNode(prev.root, layoutPrompt.nodeId, (node) => ({
                ...node,
                type: 'group',
                layout: { direction: layout.direction, weights: layout.weights },
              })),
            }))
            setLayoutPrompt(null)
            notify('布局已保存')
          }}
        />
      )}

      {pathPrompt && (
        <div className="mm-modal-backdrop" onMouseDown={() => setPathPrompt(null)}>
          <div className="mm-modal" onMouseDown={(event) => event.stopPropagation()}>
            <h3 className="mm-modal-title">本地代码</h3>
            <p className="mm-modal-hint">输入这个节点对应的代码位置（目录或文件，支持 ~）</p>
            <input
              className="mm-modal-input"
              autoFocus
              value={pathPrompt.value}
              placeholder="~/projects/my-app"
              onChange={(event) =>
                setPathPrompt((prev) => (prev ? { ...prev, value: event.target.value } : prev))
              }
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  confirmPath()
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setPathPrompt(null)
                }
              }}
            />
            <div className="mm-modal-actions">
              <button type="button" onClick={() => setPathPrompt(null)}>取消</button>
              <button type="button" className="mm-btn-primary" onClick={confirmPath}>确定</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

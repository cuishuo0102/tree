// 思维导图的数据模型：一棵纯数据的树，所有操作都返回新对象（不改原树）。
let seq = 0

export function uid() {
  seq += 1
  return `n${Math.random().toString(36).slice(2, 8)}${seq.toString(36)}`
}

export function createNode(text = '新节点', children = []) {
  return { id: uid(), text, collapsed: false, children }
}

export function cloneTree(node) {
  return {
    id: node.id,
    text: node.text,
    collapsed: Boolean(node.collapsed),
    children: node.children.map(cloneTree),
  }
}

/** 深拷贝并生成全新 id（用于粘贴，避免与原节点冲突） */
export function cloneTreeWithNewIds(node) {
  return {
    id: uid(),
    text: node.text,
    collapsed: Boolean(node.collapsed),
    children: node.children.map(cloneTreeWithNewIds),
  }
}

export function findNode(node, id) {
  if (!node) return null
  if (node.id === id) return node
  for (const child of node.children) {
    const hit = findNode(child, id)
    if (hit) return hit
  }
  return null
}

export function findParent(node, id, parent = null) {
  if (!node) return null
  if (node.id === id) return parent
  for (const child of node.children) {
    const hit = findParent(child, id, node)
    if (hit) return hit
  }
  return null
}

/** 用 updater 替换 id 对应的节点；未命中时返回原引用（便于判断是否有变化） */
export function updateNode(node, id, updater) {
  if (node.id === id) return updater(node)
  let changed = false
  const children = node.children.map((child) => {
    const next = updateNode(child, id, updater)
    if (next !== child) changed = true
    return next
  })
  return changed ? { ...node, children } : node
}

/** 删除子树；删除根节点时返回 null */
export function removeNode(node, id) {
  if (node.id === id) return null
  let changed = false
  const children = []
  for (const child of node.children) {
    const next = removeNode(child, id)
    if (next !== child) changed = true
    if (next) children.push(next)
  }
  return changed ? { ...node, children } : node
}

export function countDescendants(node) {
  return node.children.reduce((sum, child) => sum + 1 + countDescendants(child), 0)
}

export function expandAll(node) {
  return {
    ...node,
    collapsed: false,
    children: node.children.map(expandAll),
  }
}

/** 全部折叠：根节点保持展开，其余有子节点的都收起 */
export function collapseAll(node) {
  return {
    ...node,
    collapsed: false,
    children: node.children.map(collapseDeep),
  }
}

function collapseDeep(node) {
  return {
    ...node,
    collapsed: node.children.length > 0,
    children: node.children.map(collapseDeep),
  }
}

/** 校验从 localStorage 读回的数据，损坏时返回 null */
export function isValidTree(node) {
  if (!node || typeof node !== 'object') return false
  if (typeof node.id !== 'string' || typeof node.text !== 'string') return false
  if (!Array.isArray(node.children)) return false
  return node.children.every(isValidTree)
}

export function createDemoTree() {
  return createNode('思维导图', [
    createNode('折叠', [
      createNode('点节点右侧的圆形按钮'),
      createNode('或按空格键切换'),
      createNode('折叠后显示隐藏节点数'),
    ]),
    createNode('复制 / 剪切 / 粘贴', [
      createNode('⌘/Ctrl + C 复制子树'),
      createNode('⌘/Ctrl + X 剪切子树'),
      createNode('⌘/Ctrl + V 粘贴为子节点'),
      createNode('剪贴板为应用内共享'),
    ]),
    createNode('编辑节点', [
      createNode('双击或 F2 进入编辑'),
      createNode('Tab 新建子节点'),
      createNode('Enter 新建同级节点'),
      createNode('Delete 删除子树'),
    ]),
    createNode('浏览', [
      createNode('方向键切换选中节点'),
      createNode('拖拽空白处平移'),
      createNode('⌘/Ctrl + 滚轮缩放'),
    ]),
  ])
}

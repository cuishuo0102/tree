// 树布局：横向（左→右）排布，父节点垂直居中于其可见子树。
const NODE_HEIGHT = 38
const GAP_X = 62
const GAP_Y = 16
const PADDING = 48
const MIN_WIDTH = 96
const MAX_WIDTH = 300
const H_PADDING = 44
const FONT = '500 13.5px system-ui, -apple-system, "PingFang SC", sans-serif'
const ROOT_FONT = '600 15px system-ui, -apple-system, "PingFang SC", sans-serif'

let measureCtx
let measureFailed = false

function getMeasureCtx() {
  if (measureCtx) return measureCtx
  if (measureFailed || typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  measureCtx = canvas.getContext('2d')
  if (!measureCtx) {
    measureFailed = true
    return null
  }
  return measureCtx
}

function textWidth(text, font) {
  const ctx = getMeasureCtx()
  if (!ctx) return text.length * (font === ROOT_FONT ? 8.4 : 7.6)
  ctx.font = font
  return ctx.measureText(text).width
}

export function nodeWidth(text, isRoot = false) {
  const width = textWidth(text, isRoot ? ROOT_FONT : FONT) + H_PADDING
  return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.ceil(width)))
}

function visibleChildren(node) {
  return node.collapsed ? [] : node.children
}

function bezierPath(x1, y1, x2, y2) {
  const dx = Math.max(30, (x2 - x1) * 0.55)
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
}

/**
 * 计算整棵树的坐标。
 * 返回 { nodes, edges, width, height }
 * nodes: [{ ...原节点字段, x, y, w, h, depth, hasChildren, hiddenCount }]
 * edges: [{ id, d }]
 */
export function computeLayout(root) {
  const nodes = []
  const edges = []
  const heights = new Map()

  function subtreeHeight(node) {
    const cached = heights.get(node.id)
    if (cached !== undefined) return cached
    const kids = visibleChildren(node)
    let height = NODE_HEIGHT
    if (kids.length) {
      const total =
        kids.reduce((sum, kid) => sum + subtreeHeight(kid), 0) + GAP_Y * (kids.length - 1)
      height = Math.max(NODE_HEIGHT, total)
    }
    heights.set(node.id, height)
    return height
  }

  function place(node, x, top, depth) {
    const height = subtreeHeight(node)
    const width = nodeWidth(node.text, depth === 0)
    const y = top + height / 2 - NODE_HEIGHT / 2

    nodes.push({
      id: node.id,
      text: node.text,
      type: node.type,
      path: node.path,
      collapsed: node.collapsed,
      x,
      y,
      w: width,
      h: NODE_HEIGHT,
      depth,
      hasChildren: node.children.length > 0,
      hiddenCount: node.collapsed ? countAll(node) : 0,
    })

    const kids = visibleChildren(node)
    if (!kids.length) return

    const kidsTotal =
      kids.reduce((sum, kid) => sum + subtreeHeight(kid), 0) + GAP_Y * (kids.length - 1)
    let cursor = top + (height - kidsTotal) / 2

    for (const kid of kids) {
      const kidHeight = subtreeHeight(kid)
      const childX = x + width + GAP_X
      place(kid, childX, cursor, depth + 1)
      edges.push({
        id: `${node.id}->${kid.id}`,
        d: bezierPath(x + width, y + NODE_HEIGHT / 2, childX, cursor + kidHeight / 2),
      })
      cursor += kidHeight + GAP_Y
    }
  }

  place(root, PADDING, PADDING, 0)

  let maxRight = 0
  let maxBottom = 0
  for (const node of nodes) {
    maxRight = Math.max(maxRight, node.x + node.w)
    maxBottom = Math.max(maxBottom, node.y + node.h)
  }

  return {
    nodes,
    edges,
    width: Math.max(maxRight + PADDING, 320),
    height: Math.max(maxBottom + PADDING, 200),
  }
}

function countAll(node) {
  return node.children.reduce((sum, child) => sum + 1 + countAll(child), 0)
}

export const LAYOUT_CONSTANTS = { NODE_HEIGHT, GAP_X, GAP_Y, PADDING }

/**
 * 计算浏览器窗口之外的剩余屏幕区域，用于摆放编辑器窗口。
 * 返回屏幕坐标（macOS 用 point，与 CSS px 数值一致）。
 */
export function computeRestRect() {
  const screen = window.screen
  const availLeft = screen.availLeft ?? 0
  const availTop = screen.availTop ?? 0
  const availRight = availLeft + (screen.availWidth ?? screen.width)
  const availBottom = availTop + (screen.availHeight ?? screen.height)

  const page = {
    left: window.screenX,
    top: window.screenY,
    right: window.screenX + window.outerWidth,
    bottom: window.screenY + window.outerHeight,
  }

  const candidates = [
    { side: 'left', x: availLeft, y: availTop, width: page.left - availLeft, height: availBottom - availTop },
    { side: 'right', x: page.right, y: availTop, width: availRight - page.right, height: availBottom - availTop },
    { side: 'top', x: availLeft, y: availTop, width: availRight - availLeft, height: page.top - availTop },
    {
      side: 'bottom',
      x: availLeft,
      y: page.bottom,
      width: availRight - availLeft,
      height: availBottom - page.bottom,
    },
  ]

  const usable = candidates.filter((item) => item.width >= 320 && item.height >= 240)
  usable.sort((a, b) => b.width * b.height - a.width * a.height)
  const best = usable[0]

  if (best) {
    return {
      x: Math.round(best.x),
      y: Math.round(best.y),
      width: Math.round(best.width),
      height: Math.round(best.height),
      side: best.side,
      fallback: false,
    }
  }

  // 浏览器窗口把屏幕占满了：退化为整块屏幕区域，至少保证能按布局摆放
  return {
    x: Math.round(availLeft),
    y: Math.round(availTop),
    width: Math.round(availRight - availLeft),
    height: Math.round(availBottom - availTop),
    side: 'screen',
    fallback: true,
  }
}


/** 按权重把矩形切成若干份：direction = 'row'（左右）| 'column'（上下） */
export function splitRects(rect, direction, weights) {
  const list = weights && weights.length ? weights : [1]
  const total = list.reduce((sum, w) => sum + (Number(w) > 0 ? Number(w) : 1), 0) || 1
  let acc = 0
  return list.map((weight, index) => {
    const w = Number(weight) > 0 ? Number(weight) : 1
    const start = acc / total
    acc += w
    const end = acc / total
    if (direction === 'column') {
      return {
        x: rect.x,
        y: Math.round(rect.y + rect.height * start),
        width: rect.width,
        height: Math.round(rect.height * (end - start)),
      }
    }
    return {
      x: Math.round(rect.x + rect.width * start),
      y: rect.y,
      width: Math.round(rect.width * (end - start)),
      height: rect.height,
    }
  })
}

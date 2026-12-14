import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const TYPES = [
  { id: 'text', label: '文本' },
  { id: 'code', label: '本地代码' },
  { id: 'group', label: '组激活节点' },
]

export default function NodeContextMenu({
  x,
  y,
  node,
  onEdit,
  onChangeType,
  onEditPath,
  onLayoutConfig,
  onDelete,
  onClose,
}) {
  const ref = useRef(null)
  const [submenuOpen, setSubmenuOpen] = useState(false)
  const [position, setPosition] = useState({ x, y })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    setPosition({
      x: Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - rect.height - 8)),
    })
  }, [x, y])

  useEffect(() => {
    function onPointerDown(event) {
      if (!ref.current?.contains(event.target)) onClose()
    }
    function onKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])

  const currentType = node?.type === 'group' ? 'group' : node?.type === 'code' ? 'code' : 'text'

  return (
    <div
      ref={ref}
      className="mm-menu"
      style={{ left: position.x, top: position.y }}
      role="menu"
      onContextMenu={(event) => event.preventDefault()}
    >
      <button type="button" className="mm-menu-item" onClick={onEdit}>
        编辑名称
      </button>

      {node?.type === 'code' && (
        <button type="button" className="mm-menu-item" onClick={onEditPath}>
          改变本地目录
        </button>
      )}

      <div
        className="mm-menu-item mm-menu-sub-trigger"
        onMouseEnter={() => setSubmenuOpen(true)}
        onMouseLeave={() => setSubmenuOpen(false)}
      >
        <span>改变为</span>
        <span className="mm-menu-arrow">▸</span>

        {submenuOpen && (
          <div className="mm-submenu">
            {TYPES.map((type) => (
              <button
                key={type.id}
                type="button"
                className={`mm-menu-item${currentType === type.id ? ' is-active' : ''}`}
                onClick={() => onChangeType(type.id)}
              >
                {type.label}
                {currentType === type.id && <span className="mm-menu-check">✓</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      {node?.type === 'group' && (
        <button type="button" className="mm-menu-item" onClick={onLayoutConfig}>
          布局配置
        </button>
      )}

      <div className="mm-menu-sep" />
      <button type="button" className="mm-menu-item is-danger" onClick={onDelete}>
        删除
      </button>
    </div>
  )
}

import { useMemo, useState } from 'react'

export default function LayoutConfigModal({ node, restRect, onSave, onClose }) {
  const children = node?.children ?? []
  const [direction, setDirection] = useState(node?.layout?.direction === 'column' ? 'column' : 'row')
  const [weights, setWeights] = useState(() => {
    const result = {}
    for (const child of children) {
      const saved = Number(node?.layout?.weights?.[child.id])
      result[child.id] = saved > 0 ? saved : 1
    }
    return result
  })

  const weightList = useMemo(
    () => children.map((child) => weights[child.id] ?? 1),
    [children, weights],
  )
  const total = weightList.reduce((sum, w) => sum + (Number(w) > 0 ? Number(w) : 1), 0) || 1

  function setWeight(id, value) {
    setWeights((prev) => ({ ...prev, [id]: value }))
  }

  return (
    <div className="mm-modal-backdrop" onMouseDown={onClose}>
      <div className="mm-modal mm-layout-modal" onMouseDown={(event) => event.stopPropagation()}>
        <h3 className="mm-modal-title">布局配置</h3>
        <p className="mm-modal-hint">子节点按比例切分 rest 区域（浏览器窗口之外的屏幕空间）</p>

        <div className="mm-segmented" role="group" aria-label="切分方向">
          <button
            type="button"
            className={direction === 'row' ? 'is-active' : ''}
            onClick={() => setDirection('row')}
          >
            横向切分
          </button>
          <button
            type="button"
            className={direction === 'column' ? 'is-active' : ''}
            onClick={() => setDirection('column')}
          >
            纵向切分
          </button>
        </div>

        {children.length === 0 ? (
          <p className="mm-layout-empty">这个节点还没有子节点，先在它下面添加子节点再配置布局。</p>
        ) : (
          <>
            <div
              className="mm-layout-preview"
              style={{
                aspectRatio: `${restRect?.width || 16} / ${restRect?.height || 9}`,
                flexDirection: direction === 'column' ? 'column' : 'row',
              }}
            >
              {children.map((child, index) => {
                const weight = Number(weightList[index]) > 0 ? Number(weightList[index]) : 1
                const percent = Math.round((weight / total) * 100)
                const horizontal = direction === 'row'
                return (
                  <div
                    key={child.id}
                    className="mm-layout-region"
                    style={{
                      flexGrow: weight,
                      flexBasis: 0,
                      borderRight: horizontal && index < children.length - 1 ? '1px dashed #cfd3e6' : undefined,
                      borderBottom: !horizontal && index < children.length - 1 ? '1px dashed #cfd3e6' : undefined,
                    }}
                  >
                    <span className="mm-layout-region-name">{child.text}</span>
                    <span className="mm-layout-region-meta">
                      {child.type === 'code' ? '本地代码' : '文本'} · {percent}%
                    </span>
                  </div>
                )
              })}
            </div>

            <ul className="mm-layout-children">
              {children.map((child) => (
                <li key={child.id}>
                  <span className="mm-layout-child-name">{child.text}</span>
                  <input
                    className="mm-layout-weight"
                    type="number"
                    min="1"
                    step="1"
                    value={weights[child.id] ?? 1}
                    onChange={(event) => setWeight(child.id, Number(event.target.value) || 1)}
                  />
                  <span className="mm-layout-percent">
                    {Math.round(((Number(weights[child.id]) > 0 ? Number(weights[child.id]) : 1) / total) * 100)}%
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="mm-modal-actions">
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="mm-btn-primary"
            onClick={() => onSave({ direction, weights })}
          >
            保存
          </button>
        </div>
      </div>
    </div>
  )
}

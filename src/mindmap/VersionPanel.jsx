function formatTime(value) {
  if (!value) return '未知时间'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '未知时间'
  return date.toLocaleString('zh-CN', { hour12: false })
}

export default function VersionPanel({ open, versions, currentVersion, loading, onClose, onRestore }) {
  if (!open) return null

  return (
    <aside className="mm-panel" aria-label="版本历史">
      <header className="mm-panel-head">
        <div>
          <h2>版本历史</h2>
          <p>每次保存生成一个版本，可随时恢复</p>
        </div>
        <button type="button" className="mm-panel-close" onClick={onClose} title="关闭">
          ✕
        </button>
      </header>

      {loading && <p className="mm-panel-empty">加载中…</p>}

      {!loading && versions.length === 0 && <p className="mm-panel-empty">还没有版本记录</p>}

      {!loading && versions.length > 0 && (
        <ul className="mm-version-list">
          {versions.map((item) => {
            const isCurrent = item.version === currentVersion
            return (
              <li key={item.version} className={isCurrent ? 'is-current' : ''}>
                <div className="mm-version-row">
                  <strong>v{item.version}</strong>
                  {isCurrent && <span className="mm-tag">当前</span>}
                  <time>{formatTime(item.updatedAt)}</time>
                </div>
                <div className="mm-version-row">
                  <span className="mm-version-meta">{item.nodeCount} 个节点</span>
                  <button
                    type="button"
                    onClick={() => onRestore(item.version)}
                    disabled={isCurrent}
                    title={isCurrent ? '已经是当前版本' : `恢复到 v${item.version}`}
                  >
                    恢复
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </aside>
  )
}

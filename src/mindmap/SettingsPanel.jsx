import { useEffect, useState } from 'react'

const TABS = [{ id: 'node', label: '节点设置' }]

export default function SettingsPanel({
  open,
  activeTab,
  onSelectTab,
  onClose,
  editors = [],
  editor = null,
  saving = false,
  onSaveEditor,
}) {
  const [draft, setDraft] = useState(editor?.id ?? null)

  useEffect(() => {
    if (open) setDraft(editor?.id ?? null)
  }, [open, editor?.id])

  if (!open) return null

  return (
    <aside className="mm-panel mm-settings" aria-label="设置">
      <header className="mm-panel-head">
        <div>
          <h2>设置</h2>
        </div>
        <button type="button" className="mm-panel-close" onClick={onClose} title="关闭">
          ✕
        </button>
      </header>

      <div className="mm-settings-body">
        <nav className="mm-settings-tabs" aria-label="设置分类">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`mm-settings-tab${activeTab === tab.id ? ' is-active' : ''}`}
              onClick={() => onSelectTab(tab.id)}
              aria-current={activeTab === tab.id ? 'page' : undefined}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <section className="mm-settings-content" data-tab={activeTab}>
          {activeTab === 'node' && (
            <div className="mm-setting-group">
              <h3 className="mm-setting-title">本地代码</h3>
              <p className="mm-setting-hint">选择用哪个编辑器打开「本地代码」节点对应的目录</p>

              <div className="mm-editor-list">
                {editors.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!item.installed}
                    className={`mm-editor-option${draft === item.id ? ' is-selected' : ''}`}
                    onClick={() => setDraft(item.id)}
                  >
                    <span className="mm-editor-radio" />
                    <span className="mm-editor-info">
                      <strong>{item.label}</strong>
                      <code>{item.appPath || item.cliPath || '未检测到安装'}</code>
                    </span>
                  </button>
                ))}
              </div>

              <div className="mm-setting-actions">
                <button
                  type="button"
                  className="mm-btn-primary"
                  disabled={!draft || draft === (editor?.id ?? null) || saving}
                  onClick={() => onSaveEditor?.(draft)}
                >
                  {saving ? '保存中…' : '保存'}
                </button>
                <span className="mm-setting-current">
                  {editor ? `当前：${editor.label}` : '尚未选择编辑器'}
                </span>
              </div>
            </div>
          )}
        </section>
      </div>
    </aside>
  )
}

async function request(path, options = {}) {
  const init = { method: options.method || 'GET', headers: {} }
  if (options.body !== undefined) {
    init.headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(options.body)
  }
  const res = await fetch(`/api${path}`, init)
  let data = {}
  try {
    data = await res.json()
  } catch {
    // 非 JSON 响应
  }
  if (!res.ok) {
    const error = new Error(data.error || `请求失败 (${res.status})`)
    error.status = res.status
    error.code = data.code || (res.status === 409 ? 'DATA_UNREADABLE' : 'HTTP_ERROR')
    throw error
  }
  return data
}

export const api = {
  getDocument: () => request('/document'),
  saveDocument: (root) => request('/document', { method: 'PUT', body: { root } }),
  listVersions: () => request('/versions'),
  getVersion: (version) => request(`/versions/${version}`),
  restoreVersion: (version) => request(`/versions/${version}/restore`, { method: 'POST' }),
  getSettings: () => request('/settings'),
  saveEditor: (editorId) => request('/settings', { method: 'PUT', body: { editorId } }),
  openEditor: (payload) => request('/editor/open', { method: 'POST', body: payload }),
  openGroup: (items) => request('/editor/open-group', { method: 'POST', body: { items } }),
  hideEditor: () => request('/editor/hide', { method: 'POST' }),
}

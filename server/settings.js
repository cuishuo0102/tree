import fs from 'node:fs/promises'
import path from 'node:path'
import { detectEditors, findEditor } from './editors.js'

/** 应用设置：目前只有本地代码编辑器 */
export function createSettings(dataDir) {
  const file = path.join(dataDir, 'settings.json')

  async function readAll() {
    try {
      return JSON.parse(await fs.readFile(file, 'utf8'))
    } catch {
      return {}
    }
  }

  async function getEditor() {
    const all = await readAll()
    if (!all.editor?.id) return null
    const target = findEditor(all.editor.id)
    return target?.installed ? target : null
  }

  async function saveEditor(editorId) {
    const target = findEditor(editorId)
    if (!target) {
      const error = new Error(`不支持的编辑器：${editorId}`)
      error.status = 400
      throw error
    }
    if (!target.installed) {
      const error = new Error(`${target.label} 没有安装`)
      error.status = 400
      throw error
    }
    const all = await readAll()
    const next = {
      ...all,
      editor: { id: target.id, label: target.label },
      updatedAt: new Date().toISOString(),
    }
    await fs.mkdir(dataDir, { recursive: true })
    await fs.writeFile(file, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
    return next
  }

  return { getEditor, saveEditor, detectEditors, file }
}

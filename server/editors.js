import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 支持的编辑器：app 路径 / CLI 路径 / AppleScript 进程名 */
const CANDIDATES = [
  {
    id: 'vscode',
    label: 'VSCode',
    process: 'Code',
    apps: ['/Applications/Visual Studio Code.app'],
    clis: ['/opt/homebrew/bin/code', '/usr/local/bin/code'],
  },
  {
    id: 'vscodium',
    label: 'VSCodium',
    process: 'VSCodium',
    apps: ['/Applications/VSCodium.app'],
    clis: ['/opt/homebrew/bin/codium', '/usr/local/bin/codium'],
  },
]

export function detectEditors() {
  return CANDIDATES.map((candidate) => {
    const appPath = candidate.apps.find((p) => fs.existsSync(p)) || null
    const cliPath = candidate.clis.find((p) => fs.existsSync(p)) || null
    return {
      id: candidate.id,
      label: candidate.label,
      process: candidate.process,
      appPath,
      cliPath,
      installed: Boolean(appPath || cliPath),
    }
  })
}

export function findEditor(id) {
  return detectEditors().find((editor) => editor.id === id) || null
}

// ---------- 状态 ----------

const windowMap = new Map() // folder 路径 -> 窗口标题
let managed = new Set() // 由本应用摆弄过的窗口标题
let queue = Promise.resolve()
let stateFile = null

/** 目录 -> 窗口标题 映射持久化，重启服务后也能复用已打开的窗口 */
export function initEditorWindows(dataDir) {
  stateFile = path.join(dataDir, 'editor-windows.json')
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    for (const [folder, title] of Object.entries(raw?.windows || {})) {
      if (typeof title === 'string') windowMap.set(folder, title)
    }
  } catch {
    // 首次运行或文件损坏
  }
  managed = new Set(windowMap.values())
}

async function saveWindowMap() {
  if (!stateFile) return
  try {
    await fs.promises.mkdir(path.dirname(stateFile), { recursive: true })
    await fs.promises.writeFile(
      stateFile,
      `${JSON.stringify({ windows: Object.fromEntries(windowMap) }, null, 2)}\n`,
      'utf8',
    )
  } catch {
    // 持久化失败不影响使用
  }
}

// ---------- AppleScript 工具 ----------

function esc(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

async function osascript(lines) {
  const { stdout } = await exec('osascript', lines.flatMap((line) => ['-e', line]), {
    timeout: 9000,
  })
  return stdout
}

/** 一次调用取回所有窗口标题 + 是否最小化，并确保编辑器可见 */
async function getWindowsInfo(processName) {
  try {
    const out = await osascript([
      'tell application "System Events"',
      `  if not (exists process "${processName}") then return ""`,
      `  tell process "${processName}"`,
      '    try',
      `      set visible of process "${processName}" to true`,
      '    end try',
      '    set out to ""',
      '    repeat with w in windows',
      '      set minText to "false"',
      '      try',
      '        set minText to (value of attribute "AXMinimized" of w) as text',
      '      end try',
      '      set out to out & (name of w) & "|" & minText & linefeed',
      '    end repeat',
      '    return out',
      '  end tell',
      'end tell',
    ])
    return out
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const index = line.lastIndexOf('|')
        return {
          title: line.slice(0, index),
          minimized: line.slice(index + 1) === 'true',
        }
      })
      .filter((info) => info.title)
  } catch {
    return []
  }
}

async function getFrontTitle(processName) {
  try {
    const out = await osascript([
      'tell application "System Events"',
      `  if exists process "${processName}" then`,
      `    return name of front window of process "${processName}"`,
      '  else',
      '    return ""',
      '  end if',
      'end tell',
    ])
    return out.trim()
  } catch {
    return ''
  }
}

async function closeFrontWindow(processName, title) {
  try {
    await osascript([
      'tell application "System Events"',
      `  tell process "${processName}"`,
      '    try',
      '      set w to front window',
      `      if (name of w) is "${esc(title)}" then`,
      '        perform action "AXPress" of (first button of w whose subrole is "AXCloseButton")',
      '      end if',
      '    end try',
      '  end tell',
      'end tell',
    ])
  } catch {
    // 关不掉也无所谓
  }
}

function clampRect(rect) {
  const values = ['x', 'y', 'width', 'height'].map((key) => Number(rect?.[key]))
  if (values.some((v) => !Number.isFinite(v))) return null
  const [x, y, width, height] = values.map((v) => Math.round(v))
  if (width < 320 || height < 240) return null
  return { x, y, width, height }
}

// ---------- 窗口复用 / 激活 ----------

function serialize(fn) {
  const run = queue.then(fn, fn)
  queue = run.then(
    () => {},
    () => {},
  )
  return run
}

function pickTitle(stored, titles, folder) {
  const base = path.basename(folder)
  if (stored && titles.includes(stored)) return stored
  if (stored) {
    const fuzzy = titles.find((title) => title.includes(stored) || stored.includes(title))
    if (fuzzy) return fuzzy
  }
  return titles.find((title) => title === base || title.includes(base)) || null
}

function countTitles(titles) {
  const counts = new Map()
  for (const title of titles) counts.set(title, (counts.get(title) || 0) + 1)
  return counts
}

/** 拉起一个编辑器窗口（不等待 CLI 退出），返回窗口标题 */
async function launchEditorWindow(editor, folder) {
  const before = countTitles((await getWindowsInfo(editor.process)).map((info) => info.title))

  if (editor.cliPath) {
    exec(editor.cliPath, ['-n', folder], { timeout: 20000 }).catch(() => {})
  } else {
    exec('open', ['-a', editor.appPath, folder], { timeout: 20000 }).catch(() => {})
  }

  const base = path.basename(folder)
  const mappedToOther = (title) =>
    [...windowMap.entries()].some(
      ([otherFolder, otherTitle]) => otherTitle === title && otherFolder !== folder,
    )

  for (let attempt = 0; attempt < 30; attempt += 1) {
    await sleep(150)
    const now = (await getWindowsInfo(editor.process)).map((info) => info.title)
    const counts = countTitles(now)

    // 窗口数量变多的那个标题就是新窗口（标题可能与已有窗口重名）
    const fresh = [...counts.entries()].find(([title, count]) => count > (before.get(title) || 0))
    if (fresh) {
      const [title] = fresh
      if ((before.get(title) || 0) > 0) {
        // 这个目录本来就有窗口，CLI 又开了一个；关掉重复的那个，复用已有的
        await closeFrontWindow(editor.process, title)
        await sleep(200)
      }
      return title
    }

    const byName = now.find((title) => title === base || title.includes(base))
    if (byName) return byName

    // CLI 没有开新窗口：大概率是聚焦了已经打开的旧窗口，用前台窗口标题作为它的“名字”
    if (attempt >= 6) {
      const front = await getFrontTitle(editor.process)
      if (front && !mappedToOther(front)) return front
    }
  }
  return null
}

function windowBlocks(processName, targets, minimizeTitles, delayOnce) {
  const lines = [
    'tell application "System Events"',
    `  if not (exists process "${processName}") then error "编辑器进程不存在"`,
    `  tell process "${processName}"`,
  ]

  // 目标里最小化的窗口先恢复；等系统还原动画过去再摆，否则位置会被回写
  for (const target of targets) {
    if (!target.minimized) continue
    lines.push(
      '    try',
      `      set w to window "${esc(target.title)}"`,
      '      set value of attribute "AXMinimized" of w to false',
      '    end try',
    )
  }
  if (delayOnce) lines.push('    delay 0.2')

  for (const target of targets) {
    lines.push(
      '    try',
      `      set w to window "${esc(target.title)}"`,
      ...(target.rect
        ? [
            `      set position of w to {${target.rect.x}, ${target.rect.y}}`,
            `      set size of w to {${target.rect.width}, ${target.rect.height}}`,
          ]
        : []),
      '    end try',
    )
  }

  // 只把最后一个目标抬到最前，其余只要摆好位置
  const last = targets[targets.length - 1]
  if (last) {
    lines.push(
      '    try',
      '      set frontmost to true',
      `      perform action "AXRaise" of window "${esc(last.title)}"`,
      '    end try',
    )
  }

  for (const title of minimizeTitles) {
    lines.push(
      '    try',
      `      set w to window "${esc(title)}"`,
      '      set value of attribute "AXMinimized" of w to true',
      '    end try',
    )
  }

  lines.push('  end tell', 'end tell')
  return lines
}

/**
 * 激活一组节点对应的窗口：
 * - 已有窗口就复用（聚焦 / 摆位），不重复开窗
 * - 这次不需要的、之前由我们管理的窗口会被最小化，其他无关窗口不动
 */
export function activateMany({ editor, items }) {
  return serialize(async () => {
    const target = findEditor(editor?.id)
    if (!target || !target.installed) {
      const error = new Error('还没有选择可用的本地代码编辑器')
      error.status = 400
      error.code = 'EDITOR_NOT_CONFIGURED'
      throw error
    }

    const infos = await getWindowsInfo(target.process)
    const currentTitles = infos.map((info) => info.title)
    const minimizedTitles = new Set(infos.filter((info) => info.minimized).map((info) => info.title))

    const results = []
    const targets = []
    const keep = new Set()

    for (const item of items) {
      const folder = item.path
      const rect = clampRect(item.rect)

      let title = pickTitle(windowMap.get(folder), currentTitles, folder)
      if (title) windowMap.set(folder, title)
      if (!title) {
        title = await launchEditorWindow(target, folder)
        if (title) {
          windowMap.set(folder, title)
          currentTitles.push(title)
        }
      }

      if (!title) {
        results.push({ path: folder, ok: false, error: '编辑器窗口没有出现' })
        continue
      }

      const isMinimized = minimizedTitles.has(title)
      targets.push({ title, rect, minimized: isMinimized })
      if (isMinimized) minimizedTitles.delete(title)
      keep.add(title)
      results.push({ path: folder, ok: true, title })
    }

    if (targets.length) {
      const toMinimize = [...managed].filter(
        (title) => !keep.has(title) && currentTitles.includes(title),
      )
      const delayOnce = targets.some((t) => t.minimized)
      try {
        await osascript(windowBlocks(target.process, targets, toMinimize, delayOnce))
      } catch (error) {
        for (const result of results) {
          if (result.ok) {
            result.ok = false
            result.error = error.message.split('\n')[0]
          }
        }
      }
    }

    managed = keep
    await saveWindowMap()
    return results
  })
}

/** 收起由本应用管理的窗口（只最小化我们管理的，不动编辑器里其他窗口） */
export function hideManaged(editor) {
  return serialize(async () => {
    const target = findEditor(editor?.id)
    if (!target || !target.installed) return { ok: false, error: '未配置编辑器' }

    const titles = [...managed]
    if (titles.length) {
      await osascript([
        'tell application "System Events"',
        `  if exists process "${target.process}" then`,
        `    tell process "${target.process}"`,
        '      repeat with t in {' + titles.map((t) => `"${esc(t)}"`).join(', ') + '}',
        '        try',
        '          set w to (first window whose name is (t as text))',
        '          set value of attribute "AXMinimized" of w to true',
        '        end try',
        '      end repeat',
        '    end tell',
        '  end if',
        'end tell',
      ]).catch(() => {})
    }
    managed = new Set()
    return { ok: true, count: titles.length }
  })
}

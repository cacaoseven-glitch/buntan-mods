import type { CodexJob, SessionContextUsage, SessionCost, SessionRateLimit } from 'claude-code'

const WARN = 80

type UsageLike = {
  context: SessionContextUsage
  rateLimits: readonly SessionRateLimit[]
  cost?: SessionCost
}

const pct = (n: number) => `${Math.round(n)}%`
const warn = (n: number) => (n >= WARN ? '⚠' : '')

// 残り時間（ミリ秒）を「1時間20分」「45分」の形にする。タイムゾーンに依存しない
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 60000))
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h <= 0) return `${m}分`
  return m === 0 ? `${h}時間` : `${h}時間${m}分`
}

export function remainingText(resetsAt: string | undefined, now: number): string | undefined {
  if (!resetsAt) return undefined
  const t = Date.parse(resetsAt)
  if (Number.isNaN(t)) return undefined
  return formatRemaining(t - now)
}

export function formatUsage(u: UsageLike, now: number): string {
  const parts: string[] = []
  const five = u.rateLimits.find(l => l.kind === 'five_hour')
  if (five) {
    const rem = remainingText(five.resetsAt, now)
    parts.push(`${warn(five.percentUsed)}5時間 ${pct(five.percentUsed)}${rem ? `（あと${rem}）` : ''}`)
  }
  const week = u.rateLimits.find(l => l.kind === 'seven_day')
  if (week) parts.push(`${warn(week.percentUsed)}週 ${pct(week.percentUsed)}`)
  const spend = u.rateLimits.find(l => l.kind === 'spend_limit')
  if (spend) parts.push(`${warn(spend.percentUsed)}上限 ${pct(spend.percentUsed)}`)
  if (u.context.percent !== undefined) parts.push(`${warn(u.context.percent)}会話 ${pct(u.context.percent)}`)
  if (u.rateLimits.length === 0 && u.cost) parts.push(`約 $${u.cost.usd.toFixed(2)}（推定）`)
  return parts.join(' ・ ')
}

// /usage 用：項目を 1 行ずつ説明つきで返す。データが無い項目は出さない
export function describeUsage(u: UsageLike, now: number): string {
  const lines: string[] = []
  const five = u.rateLimits.find(l => l.kind === 'five_hour')
  if (five) {
    const rem = remainingText(five.resetsAt, now)
    lines.push(`5時間の上限：${pct(five.percentUsed)} 使用${rem ? `（あと${rem}でリセット）` : ''}`)
  }
  const week = u.rateLimits.find(l => l.kind === 'seven_day')
  if (week) {
    const rem = remainingText(week.resetsAt, now)
    lines.push(`週の上限：${pct(week.percentUsed)} 使用${rem ? `（あと${rem}でリセット）` : ''}`)
  }
  const spend = u.rateLimits.find(l => l.kind === 'spend_limit')
  if (spend) lines.push(`利用額の上限：${pct(spend.percentUsed)} 使用`)
  if (u.context.percent !== undefined) {
    const tok =
      u.context.tokens !== undefined
        ? `（トークン ${u.context.tokens.toLocaleString('en-US')} / ${u.context.window.toLocaleString('en-US')}）`
        : ''
    lines.push(`会話の長さ：${pct(u.context.percent)}${tok}`)
  }
  if (u.cost) lines.push(`費用：約 $${u.cost.usd.toFixed(2)}（推定。請求額ではありません）`)
  return lines.length > 0 ? lines.join('\n') : 'まだ使用量のデータがありません。1 回やり取りすると出ます。'
}

// ---- ペイン用の純関数（トークン表示） ----

// トークン数をカンマ区切りにする（1234567 → "1,234,567"）
export const formatTokens = (n: number): string => Math.round(n).toLocaleString('en-US')

// コンテキスト使用率（0〜100）。percent が無ければ tokens / window から計算。どちらも無ければ undefined
export function contextPercent(c: { tokens?: number; window: number; percent?: number }): number | undefined {
  if (c.percent !== undefined) return c.percent
  if (c.tokens !== undefined && c.window > 0) return Math.min(100, Math.round((c.tokens / c.window) * 1000) / 10)
  return undefined
}

// 残りトークン数（tokens が未定義なら undefined）
export function remainingTokens(c: { tokens?: number; window: number }): number | undefined {
  return c.tokens === undefined ? undefined : Math.max(0, c.window - c.tokens)
}

// ---- ペイン用の純関数（使用量バー） ----

const GRADIENT = ['#22c55e', '#facc15', '#fb923c', '#ef4444'] as const // 緑 → 黄 → 橙 → 赤
export const BAR_EMPTY_BG = '#2b303b'
export const BAR_EMPTY_FG = '#cbd5e1'
export const BAR_FILLED_FG = '#0b0f14'

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, '0')

// t（0〜1）の位置の色。4 点（緑・黄・橙・赤）を線形補間した '#rrggbb'
export function gradientColor(t: number): string {
  const x = Math.max(0, Math.min(1, Number.isNaN(t) ? 0 : t)) * (GRADIENT.length - 1)
  const i = Math.min(GRADIENT.length - 2, Math.floor(x))
  const f = x - i
  const a = GRADIENT[i]!
  const b = GRADIENT[i + 1]!
  let out = '#'
  for (let k = 1; k <= 5; k += 2) {
    const ca = parseInt(a.slice(k, k + 2), 16)
    const cb = parseInt(b.slice(k, k + 2), 16)
    out += hex2(ca + (cb - ca) * f)
  }
  return out
}

// バー 1 本分のセル（常に width 個）。左から round(percent/100*width) 個が埋まり、text（半角）を中央に重ねる
export function barCells(percent: number, width: number, text: string): { ch: string; bg: string; fg: string }[] {
  const p = Math.max(0, Math.min(100, Number.isNaN(percent) ? 0 : percent))
  const filled = Math.round((p / 100) * width)
  const t = text.length > width ? text.slice(0, width) : text
  const start = Math.floor((width - t.length) / 2)
  return Array.from({ length: width }, (_, i) => {
    const isFilled = i < filled
    return {
      ch: i >= start && i < start + t.length ? t[i - start]! : ' ',
      bg: isFilled ? gradientColor(width > 1 ? 1 - i / (width - 1) : 0) : BAR_EMPTY_BG,
      fg: isFilled ? BAR_FILLED_FG : BAR_EMPTY_FG,
    }
  })
}

// ---- ダッシュボード用の純関数 ----

// 全角（CJK・全角記号・絵文字の一部）を 2 桁、それ以外を 1 桁と数えた表示幅
export function displayWidth(s: string): number {
  let w = 0
  for (const ch of s) {
    const c = ch.codePointAt(0)!
    const wide =
      (c >= 0x1100 && c <= 0x115f) ||
      (c >= 0x2e80 && c <= 0xa4cf) ||
      (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0xfe30 && c <= 0xfe6f) ||
      (c >= 0xff01 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6) ||
      (c >= 0x1f300 && c <= 0x1faff)
    w += wide ? 2 : 1
  }
  return w
}

// 表示幅が width 以下になるよう末尾を切る
export function clipWidth(s: string, width: number): string {
  let w = 0
  let out = ''
  for (const ch of s) {
    const cw = displayWidth(ch)
    if (w + cw > width) break
    out += ch
    w += cw
  }
  return out
}

// 表示幅が width になるまで右に空白を足す（超えていれば切る）
export const padWidth = (s: string, width: number): string => {
  const c = clipWidth(s, width)
  return c + ' '.repeat(Math.max(0, width - displayWidth(c)))
}

// トークンの k 表記：154900 → "154.9k"、1000 未満はそのまま、100 万以上は "1.2M"
export function formatK(n: number): string {
  const v = Math.max(0, Math.round(n))
  if (v < 1000) return String(v)
  if (v < 1_000_000) return `${(v / 1000).toFixed(1)}k`
  return `${(v / 1_000_000).toFixed(1)}M`
}

// 経過時間：143000 → "2分23秒"、45000 → "45秒"、3720000 → "1時間2分"
export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h}時間${m}分`
  if (m > 0) return `${m}分${sec}秒`
  return `${sec}秒`
}

// 残り% の色：50% 以上 緑、20〜50% 黄、20% 未満 赤
export const remainingColor = (left: number): string => (left >= 50 ? '#22c55e' : left >= 20 ? '#facc15' : '#ef4444')

// 端末ローカル時刻の H:mm（withDate なら「10/8 3:00」）
export function localClock(iso: string | undefined, withDate: boolean): string | undefined {
  if (!iso) return undefined
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return undefined
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
  return withDate ? `${d.getMonth() + 1}/${d.getDate()} ${hm}` : hm
}

const BUCKETS = 6

// バー 1 本を「色ごとの連なり」に分ける。左から round(left/100*width) 桁が埋まり（位置のグラデーション 赤→緑 を 6 段に丸める）、
// 残りは空き色 1 つ。戻り値の len の合計は常に width。greenFirst なら向きが逆（左端が緑、右端が赤）
export function barRuns(left: number, width: number, greenFirst = false): { color: string; len: number; filled: boolean }[] {
  const w = Math.max(1, Math.floor(width))
  const p = Math.max(0, Math.min(100, Number.isNaN(left) ? 0 : left))
  const filled = Math.round((p / 100) * w)
  const runs: { color: string; len: number; filled: boolean }[] = []
  for (let i = 0; i < filled; i++) {
    // 左端（0%）が赤、右端（100%）が緑。残りが多いほど緑まで伸びる
    const pos = w > 1 ? i / (w - 1) : 0
    const t = greenFirst ? pos : 1 - pos
    const color = gradientColor(Math.min(BUCKETS - 1, Math.floor(t * BUCKETS)) / (BUCKETS - 1))
    const last = runs[runs.length - 1]
    if (last && last.color === color) last.len++
    else runs.push({ color, len: 1, filled: true })
  }
  if (w - filled > 0) runs.push({ color: BAR_EMPTY_BG, len: w - filled, filled: false })
  return runs
}

// カード幅の計算。bodyColumns が 64 未満なら縦積み（1 枚 = bodyColumns）、以上なら横 2 枚
export function cardLayout(bodyColumns: number, perRow = 2): { cardWidth: number; barWidth: number; stacked: boolean } {
  const stacked = bodyColumns < 64
  const cardWidth = stacked ? bodyColumns : Math.floor((bodyColumns - (perRow - 1)) / perRow)
  return { cardWidth, barWidth: Math.max(10, cardWidth - 4), stacked }
}

// プラグイン名（'plugin名:...'）の取り出し。コロンが無ければ undefined
export function pluginOf(name: string | undefined): string | undefined {
  if (!name) return undefined
  const i = name.indexOf(':')
  return i > 0 ? name.slice(0, i) : undefined
}

// MCP ツール名 'mcp__<server>__...' の <server>
export function mcpServerOf(tool: string | undefined): string | undefined {
  const m = /^mcp__([^_](?:.*?[^_])?)__/.exec(tool ?? '')
  return m ? m[1] : undefined
}

// claude.ai コネクタの MCP サーバー名は UUID（8-4-4-4-12）。読みにくいので「コネクタ 先頭8文字」と表示する
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function displayPluginName(name: string): string {
  return UUID_RE.test(name) ? `コネクタ ${name.slice(0, 8)}` : name
}

// 担当の「いま」表示用：改行を空白にして桁数で切る
export function oneLine(s: string, width: number): string {
  const one = s.replace(/\s+/g, ' ').trim()
  return displayWidth(one) > width ? clipWidth(one, width - 1) + '…' : one
}
const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? ''
// tool.call の入力から短い説明を作る（作れなければ空）
export function activityDetail(e: any, width = 60): string {
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const tool = str(e?.tool)
  let d = ''
  if (tool === 'Bash') d = str(e.command)
  else if (tool === 'Read' || tool === 'Edit' || tool === 'Write') d = baseName(str(e.file_path))
  else if (tool === 'Grep' || tool === 'Glob') d = str(e.pattern)
  else if (tool === 'Skill') d = str(e.skill)
  else if (tool === 'Agent') d = str(e.description)
  else if (tool === 'WebFetch') {
    try {
      d = new URL(str(e.url)).host
    } catch {
      d = ''
    }
  } else if (tool.startsWith('mcp__')) {
    const server = mcpServerOf(tool)
    const tail = tool.split('__').pop() ?? ''
    d = server ? `${displayPluginName(server)} ${tail}` : tail
  }
  return oneLine(d, width)
}

// ---- Codex ジョブの読み取り（純関数） ----
// Codex プラグインの状態フォルダ：<.claude>/plugins/data/codex-openai-codex/state
export function codexStateRoot(
  pluginRoot: string | undefined,
  env: { CLAUDE_CONFIG_DIR?: string; USERPROFILE?: string; HOME?: string } = {},
): string {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')
  const root = norm(pluginRoot ?? '')
  const i = root.lastIndexOf('/plugins/')
  let base: string
  if (i > 0) base = root.slice(0, i)
  else if (env.CLAUDE_CONFIG_DIR) base = norm(env.CLAUDE_CONFIG_DIR)
  else base = `${norm(env.USERPROFILE || env.HOME || '')}/.claude`
  return `${base}/plugins/data/codex-openai-codex/state`
}

export const CODEX_JOB_MAX_AGE_MS = 2 * 3600_000
export const CODEX_FILE_MAX_AGE_MS = 3 * 3600_000

// state.json（解析済み）の配列から、このセッションで実行中の Codex ジョブを拾う
export function pickActiveCodexJobs(states: unknown[], sessionId: string, now: number): CodexJob[] {
  const out: CodexJob[] = []
  for (const st of states) {
    const jobs = (st as any)?.jobs
    if (!Array.isArray(jobs)) continue
    for (const j of jobs) {
      if (!j || typeof j !== 'object') continue
      if (j.sessionId !== sessionId) continue
      if (j.status !== 'running' && j.status !== 'queued') continue
      const updatedAt = Date.parse(j.updatedAt)
      if (!Number.isFinite(updatedAt) || now - updatedAt > CODEX_JOB_MAX_AGE_MS) continue
      const started = Date.parse(j.startedAt ?? j.createdAt)
      out.push({
        id: String(j.id),
        title: oneLine(String(j.title ?? 'Codex'), 30),
        phase: String(j.phase ?? j.status),
        startedAt: Number.isFinite(started) ? started : updatedAt,
        updatedAt,
      })
    }
  }
  return out
}

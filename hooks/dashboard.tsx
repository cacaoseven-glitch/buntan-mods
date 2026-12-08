import type { ActivityEntry, AgentSnap, CodexJob } from 'claude-code'
import type { Job, MainTurn, PluginUse } from '../types'
import {
  barRuns,
  cardLayout,
  clipWidth,
  contextPercent,
  displayPluginName,
  displayWidth,
  formatElapsed,
  formatK,
  formatTokens,
  localClock,
  oneLine,
  remainingColor,
  remainingText,
  remainingTokens,
} from './usage'

// ペイン（4 エリアのダッシュボード）の描画。データ取得は register.tsx、ここは受け取ったデータを描くだけ
export const ORANGE = '#f59e0b'
const FRAME_TOKEN = '#3f6f4f'
const FRAME_PLAIN = '#6b7280'
const FRAME_AGENT = ['#f59e0b', '#3b82f6', '#a78bfa'] as const
const NO_DATA = 'データなし（未取得）'
const PLUGIN_ROWS = 12

type UI = { Box: any; Text: any }
type Limit = { kind: string; percentUsed: number; resetsAt?: string }
export type AgentLike = {
  id: string
  description: string
  type: string
  status: string
  model?: string
  effort?: string | number
  tokenCount: number
  cost?: { usd: number }
  startTime: number
  endTime?: number
  label?: string
  toolCount?: number
}
export type DashboardData = {
  bodyColumns: number
  rows: number
  now: number
  usage: any | null // null = 取得できない／まだ無い
  agents: AgentLike[] | null
  finished: AgentSnap[] // 完了したサブエージェントのスナップショット
  activity: Record<string, ActivityEntry> // 担当ごとの直近の作業
  commands: { source: string; plugin?: string }[] | null
  codex: CodexJob[] // Codex の実行中ジョブ
  pluginUse: PluginUse
  activePlugins?: string[] // いま使っているプラグイン（黄色で出す）
  enabled: boolean
  main: string
  mainBusy?: boolean // メインが作業中なら「メイン：…」を黄色に
  jobs: Job[]
  mainTurns?: MainTurn[] // メインの 1 ターンごとの履歴（running は出さない）
  agentDefs: readonly { label: string; agent: string; model: string }[]
  who: (agent: string) => string
}

const LIMIT_LABEL: Record<string, string> = { five_hour: '5時間枠', seven_day: '週の枠', spend_limit: '利用額の上限' }
export const kindLabel = (kind: string) => LIMIT_LABEL[kind] ?? kind
const leftOf = (used: number) => Math.max(0, Math.min(100, Math.round((100 - used) * 10) / 10))
const pctText = (left: number) => `${Math.round(left)}%`

export const RUNNING = ['running', 'pending', 'waiting']
// 実行中か：waiting は「自分の裏の作業・承認・Agent 呼び出し待ち」。ターンを終えた担当（taskStatus completed）が
// 裏の作業を抱えているだけなら、もう何もしていないので実行中に数えない
export const isActive = (a: { status?: string; taskStatus?: string }) =>
  RUNNING.includes(a.status as string) && !(a.status === 'waiting' && a.taskStatus === 'completed')
export const FINISHED = ['completed', 'failed', 'killed']

// ---- 部品 ----
const heading = (U: UI, text: string, extra?: any) => (
  <U.Box gap={2}>
    <U.Text bold color={ORANGE}>◆ {text}</U.Text>
    {extra}
  </U.Box>
)
const card = (U: UI, width: number, color: string, children: any) => (
  <U.Box borderStyle="round" borderColor={color} paddingX={1} width={width} flexDirection="column">
    {children}
  </U.Box>
)
// バー 1 行 = 幅いっぱいの Box に、色ごとの Box を長さの比（flexGrow）で並べる。
// 空白文字で描くと、デスクトップでは空白が細く描かれてカードより短くなるため。
// 真ん中（50%）には白い区切りを 1 本入れる
const BAR_MID = '#e5e7eb'
type Run = { color: string; len: number }
const splitRuns = (runs: Run[], at: number): [Run[], Run[]] => {
  const a: Run[] = []
  const b: Run[] = []
  let pos = 0
  for (const r of runs) {
    const inA = Math.max(0, Math.min(r.len, at - pos))
    if (inA > 0) a.push({ color: r.color, len: inA })
    if (r.len - inA > 0) b.push({ color: r.color, len: r.len - inA })
    pos += r.len
  }
  return [a, b]
}
const segs = (U: UI, runs: Run[]) =>
  runs.map(r => <U.Box width={0} height={1} flexGrow={r.len} backgroundColor={r.color} />)
const bar = (U: UI, left: number, width: number, greenFirst = false) => {
  const runs = barRuns(left, width, greenFirst)
  const total = runs.reduce((n, r) => n + r.len, 0)
  const mid = Math.floor(total / 2)
  const [a, b] = splitRuns(runs, mid)
  return (
    <U.Box width="100%" height={1}>
      <U.Box width={0} height={1} flexGrow={mid}>{segs(U, a)}</U.Box>
      <U.Box width={1} height={1} flexShrink={0} backgroundColor={BAR_MID} />
      <U.Box width={0} height={1} flexGrow={total - mid}>{segs(U, b)}</U.Box>
    </U.Box>
  )
}
// 「ラベル の残り」「98%」「バー」「補足」の 4 行カード
const remainCard = (U: UI, width: number, frame: string, title: string, left: number, barW: number, note?: string, greenFirst = false) =>
  card(
    U,
    width,
    frame,
    <U.Box flexDirection="column">
      <U.Box gap={1}>
        <U.Text bold>{title}</U.Text>
        <U.Text bold color={remainingColor(left)}>{pctText(left)}</U.Text>
      </U.Box>
      {bar(U, left, barW, greenFirst)}
      {note !== undefined && <U.Text dimColor wrap="truncate-end">{note}</U.Text>}
    </U.Box>,
  )
const row = (U: UI, cards: any[], stacked: boolean) =>
  stacked ? <U.Box flexDirection="column">{cards}</U.Box> : <U.Box>{cards}</U.Box>


// ---- ① トークン ----
const tokenArea = (U: UI, d: DashboardData) => {
  const { usage } = d
  let body: any
  if (usage === null) {
    body = <U.Text dimColor>最初の応答のあとに表示されます</U.Text>
  } else {
    const limits: Limit[] = usage.rateLimits ?? []
    const { cardWidth, barWidth, stacked } = cardLayout(d.bodyColumns)
    const full = cardLayout(d.bodyColumns, 1)
    const limitCards =
      limits.length === 0
        ? [
            card(
              U,
              stacked ? d.bodyColumns : d.bodyColumns,
              FRAME_TOKEN,
              <U.Text dimColor>データなし（サブスクリプション外、または未取得）</U.Text>,
            ),
          ]
        : limits.map(l =>
            remainCard(
              U,
              cardWidth,
              FRAME_TOKEN,
              `${kindLabel(l.kind)} の残り`,
              leftOf(l.percentUsed),
              barWidth,
              (() => {
                const rem = remainingText(l.resetsAt, d.now)
                if (!rem) return ' '
                const at = localClock(l.resetsAt, l.kind !== 'five_hour')
                return `リセットまで${rem}${at ? `（${at}）` : ''}`
              })(),
            ),
          )
    // 2 枚ずつ横に並べる
    const lines: any[] = []
    if (stacked || limits.length === 0) lines.push(row(U, limitCards, true))
    else for (let i = 0; i < limitCards.length; i += 2) lines.push(row(U, limitCards.slice(i, i + 2), false))

    const ctx = usage.context
    const ctxPct = ctx ? contextPercent(ctx) : undefined
    let ctxCard: any
    if (!ctx || ctxPct === undefined) {
      ctxCard = card(U, full.cardWidth, FRAME_TOKEN, <U.Text dimColor>コンテキスト窓：{NO_DATA}</U.Text>)
    } else {
      const left = leftOf(ctxPct)
      const rest = remainingTokens(ctx)
      const note =
        ctx.tokens !== undefined
          ? `使用 ${formatTokens(ctx.tokens)} / ${formatTokens(ctx.window)} tokens${rest !== undefined ? ` ・ 残り約 ${formatTokens(rest)} tokens` : ''}`
          : undefined
      ctxCard = remainCard(U, full.cardWidth, FRAME_TOKEN, 'コンテキスト窓 の残り', left, full.barWidth, note, true) // コンテキスト窓だけ 左端が緑・右端が赤
    }
    body = (
      <U.Box flexDirection="column">
        {lines}
        {ctxCard}
        {usage.cost && <U.Text dimColor>料金（目安）≈${usage.cost.usd.toFixed(2)}（概算）</U.Text>}
      </U.Box>
    )
  }
  return (
    <U.Box flexDirection="column">
      {heading(U, 'トークン・残りの使用量')}
      {body}
    </U.Box>
  )
}

// ---- ② 分担Mods ----
const rolesArea = (U: UI, d: DashboardData) => {
  const labelW = Math.max(...d.agentDefs.map(a => displayWidth(a.label)))
  return (
    <U.Box flexDirection="column">
      {heading(U, '分担Mods')}
      {/* 見出しの横に詰めると切れるので、状態は見出しの下の 1 行に */}
      <U.Box gap={2}>
        <U.Text bold color={d.enabled ? 'green' : 'yellow'}>役割分担：{d.enabled ? 'オン' : 'オフ'}</U.Text>
        <U.Text wrap="truncate-end" color={d.mainBusy ? 'yellow' : undefined} bold={!!d.mainBusy}>
          メイン：{d.main}
        </U.Text>
      </U.Box>
      <U.Box borderStyle="round" borderColor={FRAME_PLAIN} paddingX={1} flexDirection="column">
        {d.agentDefs.map(r => {
          const n = d.jobs.filter(j => j.agent === r.agent).length
          // 動いているかはエンジンの担当一覧を正とする（取れないときだけ jobs）
          const active =
            d.agents !== null
              ? d.agents.some(a => isActive(a) && (a.type === r.agent || a.type === `buntan-mods:${r.agent}`))
              : d.jobs.some(j => j.agent === r.agent && j.state === 'running')
          // 動いている担当は ▶ と行全体を黄色に
          const style = { dimColor: !d.enabled && !active, color: active ? 'yellow' : undefined, bold: active }
          // 2 列：ラベルは固定幅の欄（全角の描かれ方に左右されず「…」がそろう）、右に担当
          return (
            <U.Box>
              <U.Box width={labelW + 4} flexShrink={0}>
                <U.Text {...style} wrap="truncate-end">{active ? '▶ ' : '  '}{r.label}</U.Text>
              </U.Box>
              <U.Text {...style} wrap="truncate-end">
                … {d.who(r.agent)}
                {n > 0 ? ` ×${n}` : ''}
              </U.Text>
            </U.Box>
          )
        })}
      </U.Box>
    </U.Box>
  )
}

// ---- ③ プラグイン ----
export type PluginRow = { name: string; skill: number; agent: number; mcp: number; commands: number }
export function pluginRows(commands: { source: string; plugin?: string }[] | null, use: PluginUse, active: string[] = []): PluginRow[] {
  const map = new Map<string, PluginRow>()
  const get = (name: string) => {
    let r = map.get(name)
    if (!r) map.set(name, (r = { name, skill: 0, agent: 0, mcp: 0, commands: 0 }))
    return r
  }
  for (const c of commands ?? []) if (c.source === 'plugin' && c.plugin) get(c.plugin).commands++
  for (const name of active) get(name) // 使用中なのに一覧に無いものも出す
  for (const [name, u] of Object.entries(use)) {
    const r = get(name)
    r.skill = u.skill
    r.agent = u.agent
    r.mcp = u.mcp
  }
  const total = (r: PluginRow) => r.skill + r.agent + r.mcp
  const on = (r: PluginRow) => (active.includes(r.name) ? 1 : 0)
  return [...map.values()].sort((a, b) => on(b) - on(a) || total(b) - total(a) || a.name.localeCompare(b.name))
}
export function pluginLine(r: PluginRow): string {
  const parts = [r.skill > 0 && `スキル ${r.skill}`, r.agent > 0 && `担当 ${r.agent}`, r.mcp > 0 && `MCP ${r.mcp}`].filter(Boolean)
  return parts.length > 0 ? `${displayPluginName(r.name)}  ${parts.join(' ・ ')}` : `${displayPluginName(r.name)}  読み込み済み（コマンド ${r.commands} 個）`
}
const pluginArea = (U: UI, d: DashboardData) => {
  const active = d.activePlugins ?? []
  const rows =
    d.commands === null && Object.keys(d.pluginUse).length === 0 && active.length === 0
      ? null
      : pluginRows(d.commands, d.pluginUse, active)
  let body: any
  if (rows === null) body = <U.Text dimColor>{NO_DATA}</U.Text>
  else if (rows.length === 0) body = <U.Text dimColor>まだありません</U.Text>
  else {
    const shown = rows.slice(0, PLUGIN_ROWS)
    body = (
      <U.Box flexDirection="column">
        {shown.map(r => {
          // 使用中は ▶ と黄色（分担Mods の担当表と同じ見せ方）。使ったことがあるものは白、未使用はグレー
          const on = active.includes(r.name)
          return (
            <U.Text dimColor={!on && r.skill + r.agent + r.mcp === 0} color={on ? 'yellow' : undefined} bold={on} wrap="truncate-end">
              {on ? '▶ ' : '  '}
              {pluginLine(r)}
            </U.Text>
          )
        })}
        {rows.length > shown.length && <U.Text dimColor>ほか {rows.length - shown.length} 個</U.Text>}
      </U.Box>
    )
  }
  return (
    <U.Box flexDirection="column">
      {heading(U, `使っているプラグイン  ${rows?.length ?? 0} 個`)}
      <U.Box borderStyle="round" borderColor={FRAME_PLAIN} paddingX={1} flexDirection="column">
        {body}
      </U.Box>
    </U.Box>
  )
}

// ---- ④ サブエージェント ----
const usd = (a: AgentLike) => (a.cost ? `$${a.cost.usd.toFixed(2)}` : undefined)
const metaLine = (a: AgentLike, last: string | undefined) =>
  [a.type, a.model, formatK(a.tokenCount), usd(a), last].filter(x => x !== undefined && x !== '').join(' ・ ')

// 完了欄 2 行目の末尾：経過時間（endTime があり開始より後のとき）と effort
const finishedLast = (a: AgentLike) =>
  [
    a.endTime !== undefined && a.endTime > a.startTime ? formatElapsed(a.endTime - a.startTime) : undefined,
    a.effort !== undefined ? `effort ${a.effort}` : undefined,
    a.toolCount !== undefined ? `ツール ${a.toolCount} 回` : undefined,
  ]
    .filter(x => x !== undefined)
    .join(' ・ ')

// 要約行：label があって description と違うときだけ
const summaryLine = (U: UI, a: AgentLike, w: number) =>
  a.label && oneLine(a.label, 1000) !== oneLine(a.description, 1000) ? (
    <U.Text dimColor wrap="truncate-end">  要約：{clipWidth(oneLine(a.label, 120), w - 6)}</U.Text>
  ) : null

// 担当の型は 'buntan-mods:coder' の形で来ることがある。d.who には前置きを外した名前を渡す
const kindOf = (t: string) => t.replace(/^buntan-mods:/, '')

const agentArea = (U: UI, d: DashboardData) => {
  const snaps = d.finished ?? []
  if (d.agents === null && snaps.length === 0)
    return (
      <U.Box flexDirection="column">
        {heading(U, 'サブエージェント')}
        <U.Text dimColor>{NO_DATA}</U.Text>
      </U.Box>
    )
  // live（agent.list）+ スナップショットのうち live に無い id。live で完了のものは endTime をスナップショットから取る
  const act = d.activity ?? {}
  const snapById = new Map(snaps.map(s => [s.id, s]))
  const live: AgentLike[] = (d.agents ?? []).map(a => {
    const s = FINISHED.includes(a.status) ? snapById.get(a.id) : undefined
    const toolCount = act[a.id]?.count ?? s?.toolCount
    return {
      ...a,
      ...(s ? { endTime: s.endTime } : {}),
      ...(toolCount !== undefined ? { toolCount } : {}),
      ...(!a.label && s?.label ? { label: s.label } : {}),
    }
  })
  const liveIds = new Set(live.map(a => a.id))
  const all: AgentLike[] = [...live, ...snaps.filter(s => !liveIds.has(s.id))]
  const running = all.filter(a => isActive(a))
  const finished = all.filter(a => FINISHED.includes(a.status))
  const cost = all.reduce((n, a) => n + (a.cost?.usd ?? 0), 0)
  const tokens = all.reduce((n, a) => n + a.tokenCount, 0)
  const ages = running.map(a => Math.max(0, d.now - a.startTime))
  const longest = ages.length ? Math.max(...ages) : 0
  const sum = ages.reduce((n, x) => n + x, 0)
  const codex = d.codex ?? []
  const nRun = running.length + codex.length
  const { cardWidth, stacked } = cardLayout(d.bodyColumns, Math.max(1, nRun))
  const full = cardLayout(d.bodyColumns, 1)
  const ago = (t: number) => formatElapsed(Math.max(0, d.now - t))
  // オレンジ：いま動いている担当 1 体につき 1 枚（Codex も同じ）
  const runCards: any[] = [
    ...running.map(a => {
      const cur = act[a.id]
      return card(
        U,
        cardWidth,
        FRAME_AGENT[0],
        <>
          <U.Text bold color="yellow" wrap="truncate-end">{d.who(kindOf(a.type))}</U.Text>
          <U.Text wrap="truncate-end">≈${(a.cost?.usd ?? 0).toFixed(2)}</U.Text>
          <U.Text wrap="truncate-end">{cur ? `いま：${`${cur.tool} ${cur.detail}`.trim()}` : a.description}</U.Text>
          <U.Text dimColor wrap="truncate-end">{ago(a.startTime)}</U.Text>
        </>,
      )
    }),
    ...codex.map(j =>
      card(
        U,
        cardWidth,
        FRAME_AGENT[0],
        <>
          <U.Text bold color="yellow" wrap="truncate-end">担当：Codex</U.Text>
          <U.Text wrap="truncate-end">{j.title}</U.Text>
          <U.Text wrap="truncate-end">{j.phase}</U.Text>
          <U.Text dimColor wrap="truncate-end">{ago(j.startedAt)}</U.Text>
        </>,
      ),
    ),
  ]
  if (runCards.length === 0)
    runCards.push(card(U, cardWidth, FRAME_AGENT[0], <U.Text dimColor wrap="truncate-end">動いている担当はいません</U.Text>))
  // 青：実行中の件数（サブエージェント + Codex）
  const noData = d.agents === null && codex.length === 0
  const countLines: any[] = [<U.Text bold wrap="truncate-end">{noData ? NO_DATA : `実行中 ${nRun}件`}</U.Text>]
  if (!noData && nRun > 0)
    countLines.push(<U.Text dimColor wrap="truncate-end">サブエージェント {running.length}件 ・ Codex {codex.length}件</U.Text>)
  const countCard = card(U, full.cardWidth, FRAME_AGENT[1], <U.Box flexDirection="column">{countLines}</U.Box>)
  // 紫：料金・トークン・時間
  const sumCard = card(
    U,
    full.cardWidth,
    FRAME_AGENT[2],
    <>
      <U.Text wrap="truncate-end">料金（目安） ≈${cost.toFixed(2)}（概算）</U.Text>
      <U.Text wrap="truncate-end">トークン {formatK(tokens)} ・ {all.length}体</U.Text>
      <U.Text wrap="truncate-end">
        {running.length ? `経過時間 最長 ${formatElapsed(longest)} ・ 延べ ${formatElapsed(sum)}` : '経過時間 —'}
      </U.Text>
    </>,
  )
  // 履歴：担当（type）ごとに、いちばん新しい完了の順。メインの完了したターンも「main」のグループとして混ぜる
  type Entry = { key: string; at: number; agent?: AgentLike; main?: MainTurn }
  const MAIN_KEY = ' main'
  const entries: Entry[] = [
    ...finished.map(a => ({ key: kindOf(a.type), at: a.endTime ?? a.startTime, agent: a })),
    ...(d.mainTurns ?? [])
      .filter(m => m.status === 'completed' || m.status === 'failed')
      .map(m => ({ key: MAIN_KEY, at: m.endTime ?? m.startTime, main: m })),
  ]
  entries.sort((a, b) => b.at - a.at)
  // ペインの縦幅に収まるぶん（1 体 2〜3 行）。固定部分はおよそ 40 行と見積もり、最低 3 件
  const room = Math.max(3, Math.floor((d.rows - 40 - nRun * 3) / 3))
  const shown = entries.slice(0, room)
  const groups: { key: string; items: Entry[] }[] = []
  for (const en of shown) {
    let g = groups.find(x => x.key === en.key)
    if (!g) groups.push((g = { key: en.key, items: [] }))
    g.items.push(en)
  }
  const w = Math.max(10, d.bodyColumns - 2)
  const mainLine = (m: MainTurn) =>
    clipWidth(
      `  ツール ${m.toolCount} 回 ・ ${formatElapsed((m.endTime ?? m.startTime) - m.startTime)}${m.lastTool ? ` ・ 最後：${m.lastTool}` : ''}`,
      w,
    )
  return (
    <U.Box flexDirection="column">
      {heading(U, 'サブエージェント')}
      {row(U, runCards, stacked)}
      {countCard}
      {sumCard}
      <U.Text bold>▸ 担当者別の履歴 {entries.length}件</U.Text>
      {entries.length === 0 && <U.Text dimColor>なし</U.Text>}
      {groups.map(g => (
        <U.Box flexDirection="column">
          <U.Text bold wrap="truncate-end">
            {g.key === MAIN_KEY ? `メイン（${d.main}）` : d.who(g.key)} {entries.filter(x => x.key === g.key).length}件
          </U.Text>
          {g.items.map(en => {
            const a = en.agent
            const m = en.main
            if (m)
              return (
                <U.Box flexDirection="column">
                  <U.Text wrap="truncate-end">
                    {m.status === 'completed' ? <U.Text color="green">✓</U.Text> : <U.Text color="red">✗</U.Text>} {clipWidth(m.description, w - 2)}
                  </U.Text>
                  <U.Text dimColor wrap="truncate-end">{mainLine(m)}</U.Text>
                </U.Box>
              )
            if (!a) return null
            return (
              <U.Box flexDirection="column">
                <U.Text wrap="truncate-end">
                  {a.status === 'completed' ? <U.Text color="green">✓</U.Text> : <U.Text color="red">✗</U.Text>} {clipWidth(a.description, w - 2)}
                </U.Text>
                {summaryLine(U, a, w)}
                <U.Text dimColor wrap="truncate-end">  {metaLine(a, finishedLast(a))}</U.Text>
              </U.Box>
            )
          })}
        </U.Box>
      ))}
      {entries.length > shown.length && <U.Text dimColor>ほか {entries.length - shown.length} 件</U.Text>}
    </U.Box>
  )
}

// 1 エリアの描画が例外でも、ほかのエリアは出す
const safe = (U: UI, name: string, f: () => any) => {
  try {
    return f()
  } catch {
    return (
      <U.Box flexDirection="column">
        {heading(U, name)}
        <U.Text dimColor>{NO_DATA}</U.Text>
      </U.Box>
    )
  }
}

export function renderDashboard(U: UI, d: DashboardData) {
  return (
    <U.Box flexDirection="column" gap={1}>
      {safe(U, 'トークン・残りの使用量', () => tokenArea(U, d))}
      {safe(U, '分担Mods', () => rolesArea(U, d))}
      {safe(U, '使っているプラグイン', () => pluginArea(U, d))}
      {safe(U, 'サブエージェント', () => agentArea(U, d))}
    </U.Box>
  )
}

import type { ActivityEntry, AgentSnap, CodexJob } from 'claude-code'
import type { Job, PluginUse } from '../types'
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
  padWidth,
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
  enabled: boolean
  main: string
  jobs: Job[]
  agentDefs: readonly { label: string; agent: string; model: string }[]
  who: (agent: string) => string
}

const LIMIT_LABEL: Record<string, string> = { five_hour: '5時間枠', seven_day: '週の枠', spend_limit: '利用額の上限' }
export const kindLabel = (kind: string) => LIMIT_LABEL[kind] ?? kind
const leftOf = (used: number) => Math.max(0, Math.min(100, Math.round((100 - used) * 10) / 10))
const pctText = (left: number) => `${Math.round(left)}%`

export const RUNNING = ['running', 'pending', 'waiting']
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
// バー 1 行 = 親 Text 1 つ + 色ごとの子 Text 数個
const bar = (U: UI, left: number, width: number) => (
  <U.Text wrap="truncate-end">
    {barRuns(left, width).map(r => (
      <U.Text backgroundColor={r.color}>{' '.repeat(r.len)}</U.Text>
    ))}
  </U.Text>
)
// 「ラベル の残り」「98%」「バー」「補足」の 4 行カード
const remainCard = (U: UI, width: number, frame: string, title: string, left: number, barW: number, note?: string) =>
  card(
    U,
    width,
    frame,
    <U.Box flexDirection="column">
      <U.Box gap={1}>
        <U.Text bold>{title}</U.Text>
        <U.Text bold color={remainingColor(left)}>{pctText(left)}</U.Text>
      </U.Box>
      {bar(U, left, barW)}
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
      ctxCard = remainCard(U, full.cardWidth, FRAME_TOKEN, 'コンテキスト窓 の残り', left, full.barWidth, note)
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
      {heading(
        U,
        '分担Mods',
        <>
          <U.Text bold color={d.enabled ? 'green' : 'yellow'}>役割分担：{d.enabled ? 'オン' : 'オフ'}</U.Text>
          <U.Text>メイン：{d.main}</U.Text>
        </>,
      )}
      <U.Box borderStyle="round" borderColor={FRAME_PLAIN} paddingX={1} flexDirection="column">
        {d.agentDefs.map(r => {
          const n = d.jobs.filter(j => j.agent === r.agent).length
          const active = d.jobs.some(j => j.agent === r.agent && j.state === 'running')
          return (
            <U.Text dimColor={!d.enabled} wrap="truncate-end">
              {active ? <U.Text color="yellow">▶ </U.Text> : '  '}
              {padWidth(r.label, labelW)} … {d.who(r.agent)}
              {n > 0 ? ` ×${n}` : ''}
            </U.Text>
          )
        })}
      </U.Box>
    </U.Box>
  )
}

// ---- ③ プラグイン ----
export type PluginRow = { name: string; skill: number; agent: number; mcp: number; commands: number }
export function pluginRows(commands: { source: string; plugin?: string }[] | null, use: PluginUse): PluginRow[] {
  const map = new Map<string, PluginRow>()
  const get = (name: string) => {
    let r = map.get(name)
    if (!r) map.set(name, (r = { name, skill: 0, agent: 0, mcp: 0, commands: 0 }))
    return r
  }
  for (const c of commands ?? []) if (c.source === 'plugin' && c.plugin) get(c.plugin).commands++
  for (const [name, u] of Object.entries(use)) {
    const r = get(name)
    r.skill = u.skill
    r.agent = u.agent
    r.mcp = u.mcp
  }
  const total = (r: PluginRow) => r.skill + r.agent + r.mcp
  return [...map.values()].sort((a, b) => total(b) - total(a) || a.name.localeCompare(b.name))
}
export function pluginLine(r: PluginRow): string {
  const parts = [r.skill > 0 && `スキル ${r.skill}`, r.agent > 0 && `担当 ${r.agent}`, r.mcp > 0 && `MCP ${r.mcp}`].filter(Boolean)
  return parts.length > 0 ? `${displayPluginName(r.name)}  ${parts.join(' ・ ')}` : `${displayPluginName(r.name)}  読み込み済み（コマンド ${r.commands} 個）`
}
const pluginArea = (U: UI, d: DashboardData) => {
  const rows = d.commands === null && Object.keys(d.pluginUse).length === 0 ? null : pluginRows(d.commands, d.pluginUse)
  let body: any
  if (rows === null) body = <U.Text dimColor>{NO_DATA}</U.Text>
  else if (rows.length === 0) body = <U.Text dimColor>まだありません</U.Text>
  else {
    const shown = rows.slice(0, PLUGIN_ROWS)
    body = (
      <U.Box flexDirection="column">
        {shown.map(r => (
          <U.Text dimColor={r.skill + r.agent + r.mcp === 0} wrap="truncate-end">{pluginLine(r)}</U.Text>
        ))}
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
  const running = all.filter(a => RUNNING.includes(a.status))
  const finished = all.filter(a => FINISHED.includes(a.status)).sort((a, b) => b.startTime - a.startTime)
  const cost = all.reduce((n, a) => n + (a.cost?.usd ?? 0), 0)
  const tokens = all.reduce((n, a) => n + a.tokenCount, 0)
  const ages = running.map(a => Math.max(0, d.now - a.startTime))
  const longest = ages.length ? Math.max(...ages) : 0
  const sum = ages.reduce((n, x) => n + x, 0)
  const { cardWidth, stacked } = cardLayout(d.bodyColumns, 3)
  const mini = (color: string, title: string, big: string, small?: string) =>
    card(
      U,
      cardWidth,
      color,
      <>
        <U.Text dimColor wrap="truncate-end">{title}</U.Text>
        <U.Text bold wrap="truncate-end">{big}</U.Text>
        <U.Text dimColor wrap="truncate-end">{small ?? ' '}</U.Text>
      </>,
    )
  const cards = [
    mini(FRAME_AGENT[0], '料金（目安）', `≈$${cost.toFixed(2)}`, '概算'),
    mini(FRAME_AGENT[1], 'トークン', `${formatK(tokens)} / ${all.length}体`),
    mini(
      FRAME_AGENT[2],
      '経過時間',
      running.length ? formatElapsed(longest) : '—',
      running.length ? `延べ ${formatElapsed(sum)}` : '—',
    ),
  ]
  // 完了欄の件数：ペインの縦幅に収まるぶん（1 体 2 行）。固定部分はおよそ 40 行と見積もり、最低 3 件
  const room = Math.max(3, Math.floor((d.rows - 40 - running.length * 3) / 3))
  const shown = finished.slice(0, room)
  const w = Math.max(10, d.bodyColumns - 2)
  return (
    <U.Box flexDirection="column">
      {heading(U, 'サブエージェント')}
      {row(U, cards, stacked)}
      <U.Text bold>▸ 実行中 {running.length}件</U.Text>
      {running.length === 0 && <U.Text dimColor>{d.agents === null ? NO_DATA : 'なし'}</U.Text>}
      {running.map(a => (
        <U.Box flexDirection="column">
          <U.Text color="yellow" wrap="truncate-end">▶ {clipWidth(a.description, w - 2)}</U.Text>
          {act[a.id] && (
            <U.Text color="#facc15" wrap="truncate-end">
              {'  '}いま：{`${act[a.id]!.tool} ${act[a.id]!.detail}`.trim()}（{formatElapsed(Math.max(0, d.now - act[a.id]!.at))}前）
            </U.Text>
          )}
          {summaryLine(U, a, w)}
          <U.Text dimColor wrap="truncate-end">  {metaLine(a, formatElapsed(Math.max(0, d.now - a.startTime)))}</U.Text>
        </U.Box>
      ))}
      {(d.codex ?? []).length > 0 && <U.Text bold>{`▸ Codex 実行中 ${d.codex.length}件`}</U.Text>}
      {(d.codex ?? []).map(j => (
        <U.Box flexDirection="column">
          <U.Text color="yellow" wrap="truncate-end">⚙ {clipWidth(j.title, w - 2)}</U.Text>
          <U.Text dimColor wrap="truncate-end">{`  ${j.phase} ・ ${formatElapsed(Math.max(0, d.now - j.startedAt))}`}</U.Text>
        </U.Box>
      ))}
      <U.Text bold>▸ 完了 {finished.length}件</U.Text>
      {finished.length === 0 && <U.Text dimColor>なし</U.Text>}
      {shown.map(a => (
        <U.Box flexDirection="column">
          <U.Text wrap="truncate-end">
            {a.status === 'completed' ? <U.Text color="green">✓</U.Text> : <U.Text color="red">✗</U.Text>} {clipWidth(a.description, w - 2)}
          </U.Text>
          {summaryLine(U, a, w)}
          <U.Text dimColor wrap="truncate-end">  {metaLine(a, finishedLast(a))}</U.Text>
        </U.Box>
      ))}
      {finished.length > shown.length && <U.Text dimColor>ほか {finished.length - shown.length} 件</U.Text>}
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

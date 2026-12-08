import { expect, test } from 'claude-code/testing'

import {
  activityDetail,
  barRuns,
  codexStateRoot,
  cardLayout,
  contextPercent,
  displayPluginName,
  displayWidth,
  formatElapsed,
  formatK,
  formatTokens,
  gradientColor,
  barCells,
  mcpServerOf,
  pickActiveCodexJobs,
  pluginOf,
  remainingColor,
  remainingTokens,
} from './usage'
import { mouseFrame, mouseGround, mouseSays, mouseSaysCapped, mouseSaysWait, mouseSvg, MOUSE_W, withCodexLine } from './mouse'
import { pluginRows } from './dashboard'

const PANE = {
  plugin: 'buntan-mods',
  component: 'Pane',
  requestId: 'buntan-mods',
  props: {
    title: '分担Mods',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const NOW = Date.parse('2026-01-01T00:00:00Z')

type Opts = { usage?: unknown; usageError?: boolean; agents?: unknown[]; commands?: unknown[]; usageCalls?: { n: number } }
const setup = ($: any, on: any, o: Opts = {}) => {
  on('command.register', () => ({ value: { command: 'x' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.usage', () => {
    if (o.usageCalls) o.usageCalls.n++
    if (o.usageError) throw new Error('usage failed')
    return { value: o.usage ?? null }
  })
  on('ui.status', () => ({ value: undefined }))
  on('session.model', () => ({ value: 'Fable 5.2' }))
  on('clock.now', () => ({ value: NOW }))
  on('agent.list', () => ({ value: o.agents ?? [] }))
  on('command.list', () => ({ value: o.commands ?? [] }))
  on('tool.call', () => ({ result: {} }))
  on('session.measure', (_: any, e: any) => ({ changed: e.changed }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('prompt.submit', (_: any, e: any) => e)
  on('session.stop', (_: any, e: any) => ({ isTurnRunning: e.isTurnRunning }))
}

const USAGE = {
  startedAt: 0,
  context: { tokens: 500000, window: 1000000, percent: 50 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 2, resetsAt: new Date(NOW + (4 * 60 + 27) * 60000).toISOString() },
    { kind: 'seven_day', percentUsed: 39, resetsAt: new Date(NOW + 31 * 3600000).toISOString() },
  ],
  cost: { usd: 1.234 },
}

const agent = (o: Record<string, unknown>) => ({
  id: 'a1',
  description: 'テスト実行',
  type: 'buntan-mods:coder',
  status: 'running',
  kind: 'local_agent',
  taskStatus: 'running',
  label: 'x',
  startTime: NOW - 143000,
  cwd: '/',
  model: 'claude-sonnet-5-5',
  tokenCount: 154900,
  cost: { usd: 0.54 },
  ...o,
})

const mount = async ($: any, surface: 'desktop' | 'terminal', props: Record<string, unknown> = {}) =>
  $.ui.mount({ ...PANE, props: { ...PANE.props, ...props }, surface })
const has = async (ui: any, re: RegExp) => expect((await ui.find({ type: 'Text', text: re }))?.text, String(re)).toMatch(re)
const start = ($: any) => $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

for (const surface of ['desktop', 'terminal'] as const) {
  test(`4 つの見出しが出る (${surface})`, async ($, on) => {
    setup($, on, { usage: USAGE })
    await start($)
    const ui = await mount($, surface)
    for (const re of [/トークン・残りの使用量/, /分担Mods/, /使っているプラグイン/, /サブエージェント/]) await has(ui, re)
    await ui.unmount()
  })
}

test('トークン：残り%・リセット・コンテキスト窓・費用（概算）', async ($, on) => {
  setup($, on, { usage: USAGE })
  await start($)
  const ui = await mount($, 'desktop')
  for (const re of [
    /5時間枠 の残り/, /^98%$/, /週の枠 の残り/, /^61%$/, /リセットまで4時間27分/, /リセットまで31時間/,
    /コンテキスト窓 の残り/, /残り約 500,000 tokens/, /\$1\.23/, /概算/,
  ])
    await has(ui, re)
  await ui.unmount()
})

test('rateLimits が空なら「データなし」が出る', async ($, on) => {
  setup($, on, { usage: { startedAt: 0, context: { tokens: 10, window: 1000 }, rateLimits: [] } })
  await start($)
  const ui = await mount($, 'desktop')
  await has(ui, /データなし/)
  await ui.unmount()
})

test('session.usage が null なら案内文が出る', async ($, on) => {
  setup($, on)
  await start($)
  const ui = await mount($, 'desktop')
  await has(ui, /最初の応答のあとに表示されます/)
  await ui.unmount()
})

test('サブエージェント：実行中・完了・料金・トークン', async ($, on) => {
  setup($, on, { usage: USAGE, agents: [agent({}), agent({ id: 'a2', description: '調査', status: 'completed', startTime: NOW - 9000 })] })
  await start($)
  const ui = await mount($, 'desktop')
  for (const re of [/実行中 1件/, /担当者別の履歴 1件/, /テスト実行/, /≈\$1\.08/, /^≈\$/, /154\.9k/, /2分23秒/]) await has(ui, re)
  await ui.unmount()
})

test('サブエージェントが空なら「なし」', async ($, on) => {
  setup($, on, { usage: USAGE, agents: [] })
  await start($)
  const ui = await mount($, 'desktop')
  await has(ui, /^なし$/)
  await has(ui, /実行中 0件/)
  await ui.unmount()
})

test('サブエージェント：実行中 2 体でオレンジのカードが 2 枚、担当名と「いま：」が出る', async ($, on) => {
  setup($, on, {
    usage: USAGE,
    agents: [agent({ id: 'r1' }), agent({ id: 'r2', type: 'buntan-mods:scout', description: '調査' })],
  })
  await start($)
  await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'r1' } as any)
  await $.tool.call({ tool: 'Grep', pattern: 'foo', agentId: 'r2' } as any)
  const ui = await mount($, 'desktop')
  await has(ui, /実行中 2件/)
  const who = await ui.findAll({ type: 'Text', text: /^担当：(coder|scout)/ })
  expect(who.length).toBe(2)
  await has(ui, /^担当：coder/)
  await has(ui, /^担当：scout/)
  await has(ui, /^いま：Bash ls$/)
  await has(ui, /^いま：Grep foo$/)
  await ui.unmount()
})

test('サブエージェント：完了が 2 種類の担当にまたがると、担当ごとの見出しが出る', async ($, on) => {
  setup($, on, {
    usage: USAGE,
    agents: [
      agent({ id: 'f1', description: '実装A', status: 'completed' }),
      agent({ id: 'f2', description: '実装B', status: 'completed', startTime: NOW - 5000 }),
      agent({ id: 'f3', description: '調査C', status: 'completed', type: 'buntan-mods:scout', startTime: NOW - 9000 }),
    ],
  })
  await start($)
  const ui = await mount($, 'desktop')
  await has(ui, /担当者別の履歴 3件/)
  await has(ui, /^担当：coder.* 2件$/)
  await has(ui, /^担当：scout.* 1件$/)
  await ui.unmount()
})

test('プラグイン：読み込み済みコマンドと tool.call の使用回数', async ($, on) => {
  setup($, on, {
    commands: [
      { name: 'x', description: '', source: 'plugin', plugin: 'superpowers' },
      { name: 'y', description: '', source: 'plugin', plugin: 'idle-plugin' },
      { name: 'z', description: '', source: 'builtin' },
    ],
  })
  await start($)
  await $.tool.call({ tool: 'Skill', skill: 'superpowers:brainstorming' })
  await $.tool.call({ tool: 'Skill', skill: 'superpowers:brainstorming' })
  await $.tool.call({ tool: 'Skill', skill: 'nocolon' })
  await $.tool.call({ tool: 'Agent', subagent_type: 'buntan-mods:coder', description: 'd', prompt: 'p' })
  await $.tool.call({ tool: 'mcp__github__list_issues' })
  const ui = await mount($, 'desktop')
  for (const re of [/superpowers  スキル 2/, /buntan-mods  担当 1/, /github  MCP 1/, /idle-plugin  読み込み済み（コマンド 1 個）/, /3 個|4 個/]) await has(ui, re)
  expect(await ui.find({ type: 'Text', text: /nocolon/ })).toBeFalsy()
  await ui.unmount()
})

test('プラグインが何も無ければ「まだありません」', async ($, on) => {
  setup($, on)
  await start($)
  const ui = await mount($, 'desktop')
  await has(ui, /まだありません/)
  await ui.unmount()
})

test('狭い bodyColumns(50) でも描かれる', async ($, on) => {
  setup($, on, { usage: USAGE, agents: [agent({})] })
  await start($)
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await mount($, surface, { bodyColumns: 50 })
    await has(ui, /5時間枠 の残り/)
    await ui.unmount()
  }
})

test('session.usage が例外でも他のエリアは出る', async ($, on) => {
  setup($, on, { usageError: true })
  await start($)
  const ui = await mount($, 'desktop')
  await has(ui, /分担Mods/)
  await has(ui, /調べる/)
  await has(ui, /使っているプラグイン/)
  await ui.unmount()
})

test('分担Mods：担当表と回数', async ($, on) => {
  setup($, on)
  await start($)
  const ui = await mount($, 'desktop')
  await has(ui, /調べる/)
  await has(ui, /… 担当：scout（Haiku 5\.5）/)
  await has(ui, /役割分担：オン/)
  await has(ui, /メイン：Fable 5\.2/)
  await ui.unmount()
})

test('分担Mods：動いている担当の行は ▶ と文字が黄色、ほかは黄色でない', async ($, on) => {
  setup($, on, { agents: [agent({})] }) // coder が実行中
  await start($)
  const ui = await mount($, 'desktop')
  const coder = await ui.find({ type: 'Text', text: /▶ コードを書く/ })
  expect(coder?.props?.color).toBe('yellow')
  const coderWho = await ui.find({ type: 'Text', text: /… 担当：coder/ })
  expect(coderWho?.props?.color).toBe('yellow')
  const scout = await ui.find({ type: 'Text', text: /^ *調べる$/ })
  expect(scout?.props?.color).toBeUndefined()
  expect(scout?.text).not.toMatch(/▶/)
  const scoutWho = await ui.find({ type: 'Text', text: /… 担当：scout/ })
  expect(scoutWho?.props?.color).toBeUndefined()
  await ui.unmount()
})

test('分担Mods：メインは作業中だけ黄色、作業していなければ白', async ($, on) => {
  setup($, on)
  await start($)
  const ui = await mount($, 'desktop')
  const idle = await ui.find({ type: 'Text', text: /メイン：Fable 5\.2/ })
  expect(idle?.props?.color).toBeUndefined()
  await ui.unmount()
  await $.prompt.submit({ text: 'こんにちは' } as any)
  const ui2 = await mount($, 'desktop')
  const busy = await ui2.find({ type: 'Text', text: /メイン：Fable 5\.2/ })
  expect(busy?.props?.color).toBe('yellow')
  await ui2.unmount()
})

test('プラグイン：実行中の担当のプラグインは ▶ と黄色で先頭、ほかは黄色でない', async ($, on) => {
  setup($, on, {
    agents: [agent({})], // buntan-mods:coder が実行中
    commands: [
      { source: 'plugin', plugin: 'aaa-plugin' },
      { source: 'plugin', plugin: 'buntan-mods' },
    ],
  })
  await start($)
  const ui = await mount($, 'desktop')
  const mine = await ui.find({ type: 'Text', text: /▶ buntan-mods/ })
  expect(mine?.props?.color).toBe('yellow')
  const other = await ui.find({ type: 'Text', text: /aaa-plugin/ })
  expect(other?.props?.color).toBeUndefined()
  expect(other?.text).not.toMatch(/▶/)
  await ui.unmount()
})

test('純関数：pluginRows は使用中のものを先頭に置き、一覧に無くても加える', () => {
  const rows = pluginRows([{ source: 'plugin', plugin: 'aaa' }], { bbb: { skill: 3, agent: 0, mcp: 0 } }, ['zzz'])
  expect(rows.map(r => r.name)).toEqual(['zzz', 'bbb', 'aaa'])
})

// ---- 更新バグ修正・完了スナップショット・コネクタ名 ----
test('session.measure で usageAtom が書かれ、ペインのトークンエリアがその値で描かれる', async ($, on) => {
  setup($, on) // session.usage は null（最初は案内文）
  await start($)
  const ui = await mount($, 'desktop')
  await has(ui, /最初の応答のあとに表示されます/)
  await $.session.measure({
    context: { tokens: 100, window: 1000 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 10 }],
    changed: ['rateLimits'],
  } as any)
  await has(ui, /^90%$/)
  await has(ui, /5時間枠 の残り/)
  await ui.unmount()
})

test('Pane の描画中に session.usage を呼ばない', async ($, on) => {
  const usageCalls = { n: 0 }
  setup($, on, { usage: USAGE, usageCalls })
  await start($)
  const afterStart = usageCalls.n
  const ui = await mount($, 'desktop')
  await has(ui, /5時間枠 の残り/)
  expect(usageCalls.n).toBe(afterStart)
  await $.session.measure({ context: { tokens: 1, window: 10 }, rateLimits: [], changed: ['context'] } as any)
  expect(usageCalls.n).toBe(afterStart)
  await ui.unmount()
})

test('turn.complete で finishedAtom に残り、agent.list が空でも「完了 1件」・説明・経過時間・料金合計が出る', async ($, on) => {
  const opts: Opts = { usage: USAGE, agents: [agent({ id: 'z1', description: '実装', status: 'completed' })] }
  setup($, on, opts)
  await start($)
  await $.turn.complete({ agentId: 'z1', reason: 'answer', answer: 'ok', durationMs: 1, isAborted: false, turnId: 't' } as any)
  // 以降 agent.list が空になっても完了欄に残る
  opts.agents = [] // setup の agent.list は呼ぶたびに opts を読む
  const ui = await mount($, 'desktop')
  for (const re of [/担当者別の履歴 1件/, /実装/, /2分23秒/, /≈\$0\.54/]) await has(ui, re)
  await ui.unmount()
})

test('純関数：displayPluginName は UUID だけ「コネクタ 先頭8文字」にする', () => {
  expect(displayPluginName('1a59c906-04da-521d-bda7-7f71b9f9e01c')).toBe('コネクタ 1a59c906')
  expect(displayPluginName('superpowers')).toBe('superpowers')
})

// ---- 担当の「いま」と要約 ----
const ACT_ID = 'a1'
test('agentId 付きの tool.call で「いま：」と「要約：」が出る', async ($, on) => {
  setup($, on, { usage: USAGE, agents: [agent({ id: ACT_ID, label: '型定義を確認中' })] })
  await start($)
  await $.tool.call({ tool: 'Bash', command: 'claude plugin test x', agentId: ACT_ID } as any)
  const ui = await mount($, 'desktop')
  await has(ui, /いま：Bash claude plugin test x/)
  await ui.unmount()
})

test('メインの tool.call（agentId なし）では「いま：」が出ない', async ($, on) => {
  setup($, on, { usage: USAGE, agents: [agent({ id: ACT_ID, label: '型定義を確認中' })] })
  await start($)
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  const ui = await mount($, 'desktop')
  await has(ui, /^テスト実行$/)
  expect(await ui.find({ type: 'Text', text: /いま：/ })).toBeFalsy()
  await ui.unmount()
})

test('完了した担当に「ツール N 回」と要約が出る', async ($, on) => {
  const opts: Opts = { usage: USAGE, agents: [agent({ id: 'z2', description: '実装', status: 'completed', label: '最後にテストを通した' })] }
  setup($, on, opts)
  await start($)
  await $.tool.call({ tool: 'Read', file_path: 'C:\\a\\b.ts', agentId: 'z2' } as any)
  await $.tool.call({ tool: 'Grep', pattern: 'x', agentId: 'z2' } as any)
  await $.turn.complete({ agentId: 'z2', reason: 'answer', answer: 'ok', durationMs: 1, isAborted: false, turnId: 't' } as any)
  opts.agents = []
  const ui = await mount($, 'desktop')
  for (const re of [/担当者別の履歴 1件/, /要約：最後にテストを通した/, /ツール 2 回/]) await has(ui, re)
  await ui.unmount()
})

test('純関数：activityDetail は入力から短い説明を作る', () => {
  expect(activityDetail({ tool: 'Read', file_path: 'C:\\a\\b\\register.tsx' })).toBe('register.tsx')
  expect(activityDetail({ tool: 'Edit', file_path: '/x/y/z.ts' })).toBe('z.ts')
  expect(activityDetail({ tool: 'Bash', command: 'a\nb   c' })).toBe('a b c')
  expect(activityDetail({ tool: 'Grep', pattern: 'foo' })).toBe('foo')
  expect(activityDetail({ tool: 'Skill', skill: 'x:y' })).toBe('x:y')
  expect(activityDetail({ tool: 'Agent', description: 'd' })).toBe('d')
  expect(activityDetail({ tool: 'WebFetch', url: 'https://example.com/a/b' })).toBe('example.com')
  expect(activityDetail({ tool: 'mcp__1a59c906-04da-521d-bda7-7f71b9f9e01c__read' })).toBe('コネクタ 1a59c906 read')
  expect(activityDetail({ tool: 'mcp__github__list_issues' })).toBe('github list_issues')
  expect(activityDetail({ tool: 'TodoWrite' })).toBe('')
  expect(displayWidth(activityDetail({ tool: 'Bash', command: 'x'.repeat(200) }))).toBeLessThanOrEqual(60)
})

// ---- 純関数 ----
test('純関数：トークンのカンマ区切り・残り・使用率', () => {
  expect(formatTokens(1234567)).toBe('1,234,567')
  expect(remainingTokens({ tokens: 400, window: 1000 })).toBe(600)
  expect(remainingTokens({ window: 1000 })).toBeUndefined()
  expect(contextPercent({ tokens: 250, window: 1000 })).toBe(25)
  expect(contextPercent({ tokens: 1, window: 1000, percent: 7 })).toBe(7)
  expect(contextPercent({ window: 1000 })).toBeUndefined()
})

test('純関数：gradientColor は緑から赤へ', () => {
  expect(gradientColor(0)).toBe('#22c55e')
  expect(gradientColor(1)).toBe('#ef4444')
  expect(gradientColor(1 / 3)).toBe('#facc15')
  expect(gradientColor(2 / 3)).toBe('#fb923c')
  expect(gradientColor(-1)).toBe('#22c55e')
  expect(gradientColor(9)).toBe('#ef4444')
})

test('純関数：barCells は常に width 個', () => {
  expect(barCells(50, 32, '50%')).toHaveLength(32)
  expect(barCells(0, 32, '0%').every(c => c.bg === '#2b303b')).toBe(true)
  expect(barCells(100, 32, '').every(c => c.bg !== '#2b303b')).toBe(true)
})

test('純関数：displayWidth は全角を 2 桁と数える', () => {
  expect(displayWidth('abc')).toBe(3)
  expect(displayWidth('5時間枠')).toBe(1 + 6)
  expect(displayWidth('ａｂ')).toBe(4)
  expect(displayWidth('')).toBe(0)
})

test('純関数：formatK / formatElapsed', () => {
  expect(formatK(154900)).toBe('154.9k')
  expect(formatK(999)).toBe('999')
  expect(formatK(0)).toBe('0')
  expect(formatK(1_200_000)).toBe('1.2M')
  expect(formatElapsed(143000)).toBe('2分23秒')
  expect(formatElapsed(45000)).toBe('45秒')
  expect(formatElapsed(3720000)).toBe('1時間2分')
  expect(formatElapsed(-5)).toBe('0秒')
})

test('純関数：barRuns は合計が width で、色の連なりが少ない', () => {
  for (const [left, w] of [[98, 28], [50, 10], [0, 20], [100, 33], [150, 12], [-3, 12]] as const) {
    const runs = barRuns(left, w)
    expect(runs.reduce((n, r) => n + r.len, 0)).toBe(w)
    expect(runs.length).toBeLessThanOrEqual(7)
  }
  expect(barRuns(0, 20)).toEqual([{ color: '#2b303b', len: 20, filled: false }])
  const half = barRuns(50, 20)
  expect(half.filter(r => r.filled).reduce((n, r) => n + r.len, 0)).toBe(10)
  expect(half[half.length - 1]!.filled).toBe(false)
  expect(half[0]!.color).toBe('#ef4444') // 左端は赤
  const full = barRuns(100, 20)
  expect(full[full.length - 1]!.color).toBe('#22c55e') // 100% の右端は緑
  // greenFirst（コンテキスト窓）：左端が緑、100% の右端が赤
  const ctx = barRuns(100, 20, true)
  expect(ctx[0]!.color).toBe('#22c55e')
  expect(ctx[ctx.length - 1]!.color).toBe('#ef4444')
})

test('純関数：remainingColor・cardLayout・pluginOf・mcpServerOf', () => {
  expect(remainingColor(98)).toBe('#22c55e')
  expect(remainingColor(30)).toBe('#facc15')
  expect(remainingColor(5)).toBe('#ef4444')
  expect(cardLayout(80)).toEqual({ cardWidth: 39, barWidth: 35, stacked: false })
  expect(cardLayout(50)).toEqual({ cardWidth: 50, barWidth: 46, stacked: true })
  expect(cardLayout(10).barWidth).toBe(10)
  expect(pluginOf('superpowers:brainstorming')).toBe('superpowers')
  expect(pluginOf('nocolon')).toBeUndefined()
  expect(mcpServerOf('mcp__github__list_issues')).toBe('github')
  expect(mcpServerOf('Bash')).toBeUndefined()
})

// ---- ネズミ ----
test('純関数：mouseFrame は 12 桁・4 行固定、frame で切り替わり、地面が流れ、止め絵の 1 行目は固定', () => {
  for (const kind of ['run', 'sleep'] as const)
    for (let f = 0; f < 7; f++) {
      const rows = mouseFrame(kind, f)
      expect(rows).toHaveLength(4)
      for (const r of rows) {
        expect(r).toHaveLength(MOUSE_W)
        expect(/^[\x20-\x7e]*$/.test(r)).toBe(true)
      }
    }
  expect(mouseFrame('run', 0)[1]).toBe(' =~~(o.o )  ')
  expect(mouseFrame('run', 1)[1]).toBe(' -~~(o.o )  ')
  expect(mouseFrame('run', 0)[2]).not.toBe(mouseFrame('run', 1)[2])
  expect(mouseFrame('run', 2)[1]).toBe(mouseFrame('run', 0)[1])
  expect(mouseGround(0)).not.toBe(mouseGround(1))
  expect(mouseGround(4)).toBe(mouseGround(0))
  expect(mouseFrame('sleep', 0)[2]).toBe('   (-.- )~~ ')
  expect(new Set([0, 1, 2].map(f => mouseFrame('sleep', f)[0])).size).toBe(3)
  for (const f of [0, 1, 2, 5]) expect(mouseFrame('sleep', f, true)[0]).toBe('      z Z z ')
})

test('純関数：mouseSays は道具ごとの文、考え中、3 体で「ほか」', () => {
  const say = (tool: string, detail: string) => mouseSays({ mainBusy: true, mainActivity: { tool, detail, at: 0 }, running: [] })[0]
  expect(say('Read', 'register.tsx')).toBe('register.tsx を読んでるチュー！')
  expect(say('Edit', 'a.ts')).toBe('a.ts を書き直してるチュー！')
  expect(say('Bash', 'ls')).toBe('コマンド『ls』を走らせてるチュー！')
  expect(say('Grep', 'foo')).toBe('『foo』を探してるチュー！')
  expect(say('Agent', 'd')).toBe('担当に『d』を頼んだチュー！')
  expect(say('Skill', 'x:y')).toBe('スキル x:y を使ってるチュー！')
  expect(say('WebFetch', 'example.com')).toBe('example.com を見に行ってるチュー！')
  expect(say('MCP', 'github list')).toBe('github list を使ってるチュー！')
  expect(say('TodoWrite', '')).toBe('TodoWrite を使ってるチュー！')
  expect(mouseSays({ mainBusy: true, mainActivity: null, running: [] })).toEqual(['考え中だチュー…'])
  const r = (n: number) => Array.from({ length: n }, (_, i) => ({ name: '担当：coder', task: `t${i}`, ...(i === 0 ? { activity: { tool: 'Read', detail: 'a.ts' } } : {}) }))
  const three = mouseSays({ mainBusy: false, mainActivity: null, running: r(3) })
  expect(three).toHaveLength(3)
  expect(three[0]).toBe('担当：coder が『t0』をやってるチュー（いま：Read a.ts）')
  expect(three[1]).toBe('担当：coder が『t1』をやってるチュー')
  expect(three[2]).toBe('ほか 1 体も走ってるチュー')
})

test('純関数：mouseSaysCapped は 3 行以内で、あふれたぶんは「ほか N 体」に', () => {
  const r = (n: number) => Array.from({ length: n }, (_, i) => ({ name: '担当：coder', task: `t${i}` }))
  const a = mouseSaysCapped({ mainBusy: true, mainActivity: null, running: r(3) })
  expect(a).toHaveLength(3)
  expect(a[0]).toBe('考え中だチュー…')
  expect(a[2]).toBe('ほか 2 体も走ってるチュー')
  const b = mouseSaysCapped({ mainBusy: false, mainActivity: null, running: r(5) })
  expect(b).toHaveLength(3)
  expect(b[2]).toBe('ほか 3 体も走ってるチュー')
  expect(mouseSaysCapped({ mainBusy: true, mainActivity: null, running: r(1) })).toHaveLength(2)
})

// ---- SVG ----
test('純関数：mouseSvg は禁止要素なしの純ベクターで、アニメを含み、run と sleep で違う', () => {
  const forbidden = [/data:/i, /base64/i, /<image/i, /feImage/i, /foreignObject/i, /@font-face/i, /@import/i, /<script/i, /\son[a-z]+\s*=/i, /<text/i]
  const out = { run: mouseSvg('run'), sleep: mouseSvg('sleep') }
  for (const [k, svg] of Object.entries(out)) {
    expect(svg.startsWith('<svg'), k).toBe(true)
    expect(svg.endsWith('</svg>'), k).toBe(true)
    expect(svg.length, k).toBeLessThan(131072)
    for (const re of forbidden) expect(re.test(svg), `${k} ${re}`).toBe(false)
    expect(/<animate|<animateTransform/.test(svg), k).toBe(true)
    expect(svg).toContain('viewBox="0 0 120 100"')
  }
  expect(out.run).not.toBe(out.sleep)
})

// ---- 入力欄の上の帯（AbovePrompt） ----
const BAND = {
  plugin: 'buntan-mods',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const
const band = async ($: any, surface: 'desktop' | 'terminal' | 'vscode' | 'mobile', props: Record<string, unknown> = {}) =>
  $.ui.mount({ ...BAND, props: { ...BAND.props, ...props }, surface })
const mainDone = ($: any) => $.turn.complete({ reason: 'answer', answer: 'ok', durationMs: 1, isAborted: false, turnId: 't' } as any)
const submit = ($: any) => $.prompt.submit({ text: 'こんにちは' })

test('帯：desktop・作業中は走るネズミの Svg と吹き出しとボタン。メインの Read で「読んでるチュー！」', async ($, on) => {
  setup($, on, { usage: USAGE })
  await start($)
  const ui = await band($, 'desktop', { isWorking: true })
  const svg = await ui.find({ type: 'Svg' })
  expect(svg?.props?.alt).toBe('走っているネズミ')
  await has(ui, /考え中だチュー…/)
  expect(await ui.find({ type: 'Button', label: 'パネルを開く' })).toBeTruthy()
  await $.tool.call({ tool: 'Read', file_path: 'C:\\a\\register.tsx' } as any)
  await has(ui, /register\.tsx を読んでるチュー！/)
  await ui.unmount()
})

test('帯：desktop・isWorking false で担当なしなら、寝るネズミと「おやすみ中」だけ', async ($, on) => {
  setup($, on, { usage: USAGE })
  await start($)
  const ui = await band($, 'desktop')
  expect((await ui.find({ type: 'Svg' }))?.props?.alt).toBe('寝ているネズミ')
  await has(ui, /おやすみ中/)
  expect(await ui.find({ type: 'Text', text: /チュー！/ })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /考え中だチュー/ })).toBeFalsy()
  await ui.unmount()
})

test('帯：prompt.submit で走り、メインの turn.complete で寝る。session.stop でも寝る', async ($, on) => {
  setup($, on, { usage: USAGE })
  await start($)
  const ui = await band($, 'desktop')
  await has(ui, /おやすみ中/)
  await submit($)
  await has(ui, /考え中だチュー…/)
  expect((await ui.find({ type: 'Svg' }))?.props?.alt).toBe('走っているネズミ')
  await mainDone($)
  await has(ui, /おやすみ中/)
  await submit($)
  await has(ui, /考え中だチュー…/)
  await $.session.stop({ isTurnRunning: true } as any)
  await has(ui, /おやすみ中/)
  await $.prompt.submit({ text: '/roles', command: 'roles' } as any)
  await has(ui, /おやすみ中/)
  await ui.unmount()
})

test('帯：担当が走っている間は走り、担当の吹き出しと担当の行が出る', async ($, on) => {
  setup($, on, { usage: USAGE, agents: [agent({ id: 'a1', description: 'テスト実行' })] })
  await start($)
  await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' } as any)
  const ui = await band($, 'desktop')
  expect((await ui.find({ type: 'Svg' }))?.props?.alt).toBe('走っているネズミ')
  await has(ui, /担当：coder が『テスト実行』をやってるチュー（いま：Bash ls）/)
  await has(ui, /▶ 担当：coder（Sonnet 5\.5）「テスト実行」/)
  await ui.unmount()
})

test('帯：役割分担がオフでもネズミは出る（担当の行だけオフの文言）', async ($, on) => {
  setup($, on, { usage: USAGE })
  await start($)
  await $.command.run({ command: 'roles', args: 'off' } as any)
  const ui = await band($, 'desktop')
  expect((await ui.find({ type: 'Svg' }))?.props?.alt).toBe('寝ているネズミ')
  await has(ui, /役割分担：オフ/)
  await ui.unmount()
})

test('帯：terminal は Svg なしで ASCII のネズミ（走る／寝る）', async ($, on) => {
  setup($, on, { usage: USAGE })
  await start($)
  const ui = await band($, 'terminal', { isWorking: true })
  expect(await ui.find({ type: 'Svg' })).toBeFalsy()
  await has(ui, /\(o\.o \)/)
  await has(ui, /考え中だチュー…/)
  await ui.unmount()
  const ui2 = await band($, 'terminal')
  expect(await ui2.find({ type: 'Svg' })).toBeFalsy()
  await has(ui2, /\(-\.- \)/)
  await has(ui2, /おやすみ中/)
  await ui2.unmount()
})

test('帯：vscode・mobile でも Svg が出る', async ($, on) => {
  setup($, on, { usage: USAGE })
  await start($)
  for (const surface of ['vscode', 'mobile'] as const) {
    const ui = await band($, surface)
    expect((await ui.find({ type: 'Svg' }))?.props?.alt).toBe('寝ているネズミ')
    await ui.unmount()
  }
})

test('帯：hasSurvey true のときは何も描かない', async ($, on) => {
  setup($, on, { usage: USAGE })
  await start($)
  const ui = await band($, 'desktop', { hasSurvey: true, isWorking: true })
  expect(await ui.find({ type: 'Svg' })).toBeFalsy()
  expect(await ui.find({ type: 'Button' })).toBeFalsy()
  await ui.unmount()
})

test('帯：狭い bodyColumns(36) でも吹き出しは 3 行以内で、各行が幅に収まる', async ($, on) => {
  const agents = [1, 2, 3, 4].map(i => agent({ id: `a${i}`, description: `とても長い仕事の説明その${i}`.repeat(4) }))
  setup($, on, { usage: USAGE, agents })
  await start($)
  await submit($)
  await $.tool.call({ tool: 'Bash', command: 'x'.repeat(100) } as any)
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await band($, surface, { bodyColumns: 36 })
    const all = await ui.findAll({ type: 'Text', text: /チュー|ほか|コマンド/ })
    expect(all.length).toBeGreaterThanOrEqual(2)
    expect(all.length).toBeLessThanOrEqual(3)
    expect(all.some((t: { text: string }) => /^ほか/.test(t.text))).toBe(true)
    for (const t of all) expect(displayWidth(t.text)).toBeLessThanOrEqual(36 - 19)
    await ui.unmount()
  }
})

test('ペインに「いまの様子」は無く、4 エリアの見出しは出る', async ($, on) => {
  setup($, on, { usage: USAGE })
  await start($)
  await submit($)
  const ui = await mount($, 'desktop')
  expect(await ui.find({ type: 'Text', text: /いまの様子/ })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /\(o\.o \)/ })).toBeFalsy()
  for (const re of [/トークン・残りの使用量/, /分担Mods/, /使っているプラグイン/, /サブエージェント/]) await has(ui, re)
  await ui.unmount()
})

// ---- Codex 待ち（ネズミが起きて待つ） ----
const SID = 'sess-1'
const cjob = (o: Record<string, unknown> = {}) => ({
  id: 'task-1',
  title: 'Codex Task',
  status: 'running',
  phase: 'running',
  sessionId: SID,
  createdAt: new Date(NOW - 60000).toISOString(),
  startedAt: new Date(NOW - 45000).toISOString(),
  updatedAt: new Date(NOW - 1000).toISOString(),
  ...o,
})
// Codex プラグインの state.json（1 フォルダ）を fs と session.id のスタブで差し込む
const stubCodex = ($: any, on: any, jobs: unknown[], sessionId = SID) => {
  on('clock.every', () => ({ value: { cancel: () => {} } }))
  on('session.id', () => ({ value: sessionId }))
  on('env.get', () => ({ value: undefined }))
  on('fs.list', () => ({ value: [{ name: 'proj-0123456789abcdef', kind: 'dir', size: 0, mtimeMs: 0, isLink: false }] }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: NOW, isLink: false } }))
  on('fs.read', () => ({ value: JSON.stringify({ version: 1, config: {}, jobs }) }))
}
const callCodex = ($: any) => $.tool.call({ tool: 'Agent', subagent_type: 'codex:codex-rescue', description: 'd', prompt: 'p' } as any)

test('純関数：codexStateRoot は plugins より前を .claude とみなし、無ければ env から作る', () => {
  expect(codexStateRoot('C:\\Users\\x\\.claude\\plugins\\cache\\my-mods\\buntan-mods\\0.11.0')).toBe(
    'C:/Users/x/.claude/plugins/data/codex-openai-codex/state',
  )
  const mod = 'C:\\Users\\x\\.claude\\my-mods\\buntan-mods'
  expect(codexStateRoot(mod, { CLAUDE_CONFIG_DIR: 'D:\\cfg\\' })).toBe('D:/cfg/plugins/data/codex-openai-codex/state')
  expect(codexStateRoot(mod, { USERPROFILE: 'C:\\Users\\x' })).toBe('C:/Users/x/.claude/plugins/data/codex-openai-codex/state')
  expect(codexStateRoot(mod, { HOME: '/home/x' })).toBe('/home/x/.claude/plugins/data/codex-openai-codex/state')
})

test('純関数：pickActiveCodexJobs は同じセッションの running / queued で 2 時間以内だけ拾う', () => {
  const pick = (jobs: unknown[], sid = SID) => pickActiveCodexJobs([{ jobs }], sid, NOW)
  expect(pick([cjob()]).map(j => j.id)).toEqual(['task-1'])
  expect(pick([cjob()])[0]).toMatchObject({ title: 'Codex Task', phase: 'running', startedAt: NOW - 45000, updatedAt: NOW - 1000 })
  expect(pick([cjob()], 'other')).toEqual([])
  expect(pick([cjob({ sessionId: 'other' })])).toEqual([])
  expect(pick([cjob({ status: 'completed' })])).toEqual([])
  expect(pick([cjob({ status: 'failed' })])).toEqual([])
  expect(pick([cjob({ updatedAt: new Date(NOW - 3 * 3600000).toISOString() })])).toEqual([])
  expect(pick([cjob({ status: 'queued', phase: 'queued' })]).map(j => j.id)).toEqual(['task-1'])
  expect(pickActiveCodexJobs([null, {}, { jobs: 5 }, { jobs: [null, 3] }], SID, NOW)).toEqual([])
})

test('純関数：mouseSvg("wait") は禁止要素なしで、アニメ（瞬き・足・点）を含み、run / sleep と違う。ASCII の wait も 12 桁・4 行', () => {
  const forbidden = [/data:/i, /base64/i, /<image/i, /feImage/i, /foreignObject/i, /@font-face/i, /@import/i, /<script/i, /\son[a-z]+\s*=/i, /<text/i]
  const wait = mouseSvg('wait')
  expect(wait.startsWith('<svg') && wait.endsWith('</svg>')).toBe(true)
  expect(wait.length).toBeLessThan(131072)
  for (const re of forbidden) expect(re.test(wait), String(re)).toBe(false)
  expect(/<animate|<animateTransform/.test(wait)).toBe(true)
  expect(wait).toContain('viewBox="0 0 120 100"')
  expect(wait).not.toBe(mouseSvg('run'))
  expect(wait).not.toBe(mouseSvg('sleep'))
  for (let f = 0; f < 3; f++) {
    const rows = mouseFrame('wait', f)
    expect(rows).toHaveLength(4)
    for (const r of rows) {
      expect(r).toHaveLength(MOUSE_W)
      expect(/^[\x20-\x7e]*$/.test(r)).toBe(true)
    }
  }
  expect(mouseFrame('wait', 0)[1]).toContain('(o.o )')
})

test('純関数：mouseSaysWait は 3 行以内、withCodexLine は余裕があるときだけ足す', () => {
  const j = (i: number) => ({ id: `t${i}`, title: `Codex Task`, phase: 'running', startedAt: NOW - 143000, updatedAt: NOW })
  expect(mouseSaysWait([j(1)], NOW)).toEqual(['Codex が作業中だチュー。起きて待ってるチュー！', '・Codex Task running（2分23秒）'])
  expect(mouseSaysWait([j(1), j(2)], NOW)).toHaveLength(3)
  const many = mouseSaysWait([j(1), j(2), j(3), j(4)], NOW)
  expect(many).toHaveLength(3)
  expect(many[2]).toBe('ほか 3 件')
  expect(withCodexLine(['a'], [j(1)])).toEqual(['a', 'Codex も作業中だチュー（running）'])
  expect(withCodexLine(['a', 'b', 'c'], [j(1)])).toEqual(['a', 'b', 'c'])
  expect(withCodexLine(['a'], [])).toEqual(['a'])
})

test('帯：Codex が実行中なら起きて待つ（吹き出しにジョブ）。Codex が 0 件なら寝る', async ($, on) => {
  setup($, on, { usage: USAGE })
  stubCodex($, on, [cjob({ phase: 'verifying' })])
  await start($)
  const ui = await band($, 'desktop')
  await callCodex($)
  await mainDone($) // Codex を頼んだ呼び出し自体でメインは忙しくなるので、終わらせる
  expect((await ui.find({ type: 'Svg' }))?.props?.alt).toBe('起きて待っているネズミ')
  await has(ui, /Codex が作業中だチュー。起きて待ってるチュー！/)
  await has(ui, /・Codex Task verifying（45秒）/)
  expect(await ui.find({ type: 'Text', text: /おやすみ中/ })).toBeFalsy()
  await ui.unmount()
  const ui2 = await band($, 'terminal')
  await has(ui2, /\(o\.o \)/)
  await ui2.unmount()
})

test('帯：Codex のジョブが 0 件なら、Codex を頼んでも寝る', async ($, on) => {
  setup($, on, { usage: USAGE })
  stubCodex($, on, [])
  await start($)
  await callCodex($)
  await mainDone($)
  const ui = await band($, 'desktop')
  expect((await ui.find({ type: 'Svg' }))?.props?.alt).toBe('寝ているネズミ')
  await has(ui, /おやすみ中/)
  await ui.unmount()
})

test('帯：別セッションの Codex ジョブは無視して寝る', async ($, on) => {
  setup($, on, { usage: USAGE })
  stubCodex($, on, [cjob()], 'other-session')
  await start($)
  await $.tool.call({ tool: 'Bash', command: 'node ".../codex-companion.mjs" task --background x' } as any)
  await mainDone($)
  const ui = await band($, 'desktop')
  expect((await ui.find({ type: 'Svg' }))?.props?.alt).toBe('寝ているネズミ')
  await has(ui, /おやすみ中/)
  await ui.unmount()

})

test('帯：Bash の codex-companion で監視が始まり、起きて待つ', async ($, on) => {
  setup($, on, { usage: USAGE })
  stubCodex($, on, [cjob({ status: 'queued', phase: 'queued' })])
  await start($)
  await $.tool.call({ tool: 'Bash', command: 'node ".../codex-companion.mjs" task --background x' } as any)
  await mainDone($)
  const ui = await band($, 'desktop')
  expect((await ui.find({ type: 'Svg' }))?.props?.alt).toBe('起きて待っているネズミ')
  await ui.unmount()
})

test('帯：session.start で実行中の Codex があれば監視が始まる。Claude 側が忙しければ走り、Codex も作業中と出る', async ($, on) => {
  setup($, on, { usage: USAGE })
  stubCodex($, on, [cjob()])
  await start($)
  const ui = await band($, 'desktop')
  expect((await ui.find({ type: 'Svg' }))?.props?.alt).toBe('起きて待っているネズミ')
  await submit($)
  expect((await ui.find({ type: 'Svg' }))?.props?.alt).toBe('走っているネズミ')
  await has(ui, /考え中だチュー…/)
  await has(ui, /Codex も作業中だチュー（running）/)
  await mainDone($)
  expect((await ui.find({ type: 'Svg' }))?.props?.alt).toBe('起きて待っているネズミ')
  await ui.unmount()
})

test('パネル：Codex のカードに、担当・題名・phase・経過が出る', async ($, on) => {
  setup($, on, { usage: USAGE })
  stubCodex($, on, [cjob({ phase: 'verifying' })])
  await start($)
  await callCodex($)
  const ui = await mount($, 'desktop')
  await has(ui, /実行中 1件/)
  await has(ui, /サブエージェント 0件 ・ Codex 1件/)
  await has(ui, /^担当：Codex$/)
  await has(ui, /^Codex Task$/)
  await has(ui, /^verifying$/)
  await has(ui, /^45秒$/)
  await ui.unmount()
})

// ---- メインの履歴 ----
test('担当者別の履歴：メインの完了・失敗のターンが「メイン（」の見出しで出て、running は出ない', async ($, on) => {
  setup($, on, { usage: USAGE })
  await start($)
  await $.prompt.submit({ text: '完了するターン' } as any)
  await $.tool.call({ tool: 'Read', file_path: 'C:\a\b.ts' } as any)
  await $.tool.call({ tool: 'Bash', command: 'ls' } as any)
  await mainDone($)
  await $.prompt.submit({ text: '失敗するターン' } as any)
  await $.turn.complete({ reason: 'aborted', answer: '', durationMs: 1, isAborted: true, turnId: 't' } as any)
  await $.prompt.submit({ text: '走っているターン' } as any)
  const ui = await mount($, 'desktop')
  await has(ui, /^メイン（Fable 5\.2） 2件$/)
  await has(ui, /担当者別の履歴 2件/)
  await has(ui, /完了するターン/)
  await has(ui, /失敗するターン/)
  await has(ui, /ツール 2 回 ・ 0秒 ・ 最後：Bash ls/)
  await has(ui, /ツール 0 回/)
  expect(await ui.find({ type: 'Text', text: /走っているターン/ })).toBeFalsy()
  await ui.unmount()
})

test('帯：ターンを終えて自分の裏の作業待ち（waiting・taskStatus completed）の担当は実行中に数えない', async ($, on) => {
  setup($, on, { usage: USAGE, agents: [agent({ id: 'w1', description: '睡眠計測', status: 'waiting', taskStatus: 'completed' })] })
  await start($)
  const ui = await band($, 'desktop')
  await has(ui, /おやすみ中/)
  expect(await ui.find({ type: 'Text', text: /▶ 担当/ })).toBeFalsy()
  await ui.unmount()
  const pane = await mount($, 'desktop')
  await has(pane, /実行中 0件/)
  await pane.unmount()
})

test('帯：ターンの途中で待っている（waiting・taskStatus running）担当は実行中のまま', async ($, on) => {
  setup($, on, { usage: USAGE, agents: [agent({ id: 'w2', description: '承認待ち', status: 'waiting', taskStatus: 'running' })] })
  await start($)
  const ui = await band($, 'desktop')
  await has(ui, /▶ 担当：coder（Sonnet 5\.5）「承認待ち」/)
  await ui.unmount()
})

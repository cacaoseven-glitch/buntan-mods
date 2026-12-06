import { atom, read, update } from 'claude-code'
import type { ActivityEntry, AgentSnap, CodexJob, Register, UsageSnap } from 'claude-code'
import type { Job, MainTurn, PluginUse } from '../types'
import { renderDashboard, RUNNING } from './dashboard'
import { mouseFrame, mouseSaysCapped, mouseSaysWait, mouseSvg, withCodexLine } from './mouse'
import type { MainActivity, RunningAgent } from './mouse'
import { activityDetail, clipWidth, CODEX_FILE_MAX_AGE_MS, codexStateRoot, describeUsage, formatUsage, mcpServerOf, oneLine, pickActiveCodexJobs, pluginOf } from './usage'

const SECTION_ID = 'buntan-mods:roles'

const ROLES = `# モデルの役割分担（分担Mods）
このセッションでは、ユーザーの希望でモデルごとに役割を分けている。仕事ごとに、足りる中でいちばん安い担当へ渡す。
- 考える・考察する・指示を出す：あなた（メインのモデル。Fable 5.2 か Opus 5.5）。設計、方針決め、仕事の切り分け、レビュー、ユーザーへの説明。
- 担当（Agent ツールで呼ぶ）：
  - buntan-mods:scout（Haiku 5.5）：調べる。ファイル探し、コード検索、下調べ。読むだけ。
  - buntan-mods:coder（Sonnet 5.5）：仕様が決まっている通常の実装・修正・テスト作成。コードはまずここ。
  - codex:codex-rescue（Codex）：難しいコード。複数ファイルにまたがる変更、込み入ったロジック、原因の分かりにくいバグは、まずここに渡す。
  - buntan-mods:coder-pro（Opus 5.5）：難しいコードの予備。Codex が返事をしないときに使う。
  - buntan-mods:verifier（Haiku 5.5）：確かめる。完了条件ごとに証拠つきで合否を出す。
Codex が返事をしないとき（使用上限、未設定、エラー、空の返事、終わらない）：
- 起動し忘れているだけのことがあるので、まずユーザーに 1 回だけ確認する（例：「Codex から返事がありません。起動していますか？ 起動したら『起動した』、このまま進めるなら『coder-pro で』と答えてください」）。答えを待ち、その間に同じ仕事を進めない。
- 「起動した」なら、Codex にもう 1 回だけ渡す。それでも返事が無ければ、確認し直さずに coder-pro へ渡す。
- 「coder-pro で」なら、同じ指示をそのまま buntan-mods:coder-pro に渡す。
- 確認はこのセッションで 1 回だけ。2 回目以降に Codex が返事をしないときは、確認せずに coder-pro へ渡し、「Codex が返事をしないので coder-pro に回しました」と一言だけ伝える。/codex:setup を何度も頼まない。
- Codex が途中まで書いた変更があれば、coder-pro への指示にその状態（変わったファイル）を書く。
進め方：
- 数行の修正や、1〜2 回の検索で済む調べものは自分でやる（呼ぶほうが高くつく）。
- それ以外は、計画 → 担当へ渡す → 確かめる、の順で進める。渡す指示には、目的、対象ファイル、決めた設計、完了の条件、確認方法を書く。担当はこの会話を見ていない。
- 完了条件が 3 つ以上ある仕事は、verifier に確かめさせる。小さな仕事は自分で差分と実行結果を確かめる。担当の報告はそのまま信じない。
- 失敗したとき：指示が足りなかったなら、指示を書き直して同じ担当へ。担当の力不足なら、1 段上へ（coder → Codex → coder-pro → 自分）。同じ仕事を渡すのは 3 回まで。それでも駄目ならユーザーに報告する。
- 作業を始めるときは、最初の一行で今の状態を伝える（例：「役割分担：オン。コードは coder に渡します」／「役割分担：オフ。自分で書きます」）。状態は各メッセージ末尾の [分担：オン／オフ] で確認する。ユーザーへの説明では、担当を「担当：coder」のように呼ぶ。`

// 担当の定義（担当表はこれを map して描く）
const AGENTS = [
  { label: '調べる', agent: 'scout', model: 'Haiku 5.5' },
  { label: 'コードを書く', agent: 'coder', model: 'Sonnet 5.5' },
  { label: '難しいコード', agent: 'codex:codex-rescue', model: 'Codex' },
  { label: '難しいコード（予備）', agent: 'coder-pro', model: 'Opus 5.5' },
  { label: '確かめる', agent: 'verifier', model: 'Haiku 5.5' },
] as const

const PANE = 'buntan-mods'
const TITLE = '分担Mods'
// 画面での担当の呼び名：「担当：coder」。モデル名が分かれば（Sonnet 5.5）を添える
const agentName = (agent: string) => (agent === 'codex:codex-rescue' ? 'Codex' : agent)
const who = (agent: string, withModel = true) => {
  const name = agentName(agent)
  const model = AGENTS.find(a => a.agent === agent)?.model
  return `担当：${name}${withModel && model && model !== name ? `（${model}）` : ''}`
}
const enabledAtom = atom({ plugin: 'buntan-mods', key: 'enabled' } as const, true, { shape: 'enabled-1' })
const jobsAtom = atom({ plugin: 'buntan-mods', key: 'jobs' } as const, [], { shape: 'jobs-1' })
// プラグインごとの使用回数（tool.call を観察して数える）
const pluginUseAtom = atom({ plugin: 'buntan-mods', key: 'pluginUse' } as const, {}, { shape: 'pluginUse-1' })
// 使用量（ペインが read して描く。session.start と session.measure のイベントで書く）
const usageAtom = atom({ plugin: 'buntan-mods', key: 'usage' } as const, null, { shape: 'usage-1' })
// 完了したサブエージェントのスナップショット（agent.list から消えても完了欄に残す）
const finishedAtom = atom({ plugin: 'buntan-mods', key: 'finished' } as const, [], { shape: 'finished-1' })
// 担当ごとの直近の作業（agentId 付きの tool.call で書く。最新 30 体まで）
const activityAtom = atom({ plugin: 'buntan-mods', key: 'activity' } as const, {}, { shape: 'activity-1' })
// 実行中の経過時間を動かすための再描画用カウンタ
const tickAtom = atom({ plugin: 'buntan-mods', key: 'tick' } as const, 0, { shape: 'tick-1' })

// ネズミ：メインが作業中か、メインの直近のツール（吹き出し用）
const mainBusyAtom = atom({ plugin: 'buntan-mods', key: 'mainBusy' } as const, false, { shape: 'mainBusy-1' })
const mainActivityAtom = atom({ plugin: 'buntan-mods', key: 'mainActivity' } as const, null, { shape: 'mainActivity-1' })

// Codex の実行中ジョブ（監視タイマーが書く。帯のネズミが「起きて待つ」かの判定とパネルに使う）
// プラグインごとの呼び出し中の数（スキル・担当・MCP。tool.call の前で +1、終わったら -1）
const inUseAtom = atom({ plugin: 'buntan-mods', key: 'inUse' } as const, {}, { shape: 'inUse-1' })

// メインの 1 ターンごとの履歴（prompt.submit で足し、tool.call で数え、turn.complete / session.stop で閉じる。最新 30 件）
const mainTurnsAtom = atom({ plugin: 'buntan-mods', key: 'mainTurns' } as const, [], { shape: 'mainTurns-1' })
// 走っている（running の）メインのターンを閉じる
const closeMainTurns = (list: MainTurn[], endTime: number, status: 'completed' | 'failed'): MainTurn[] =>
  list.map(t => (t.status === 'running' ? { ...t, endTime, status } : t))

const codexAtom = atom({ plugin: 'buntan-mods', key: 'codex' } as const, [], { shape: 'codex-1' })

// 実行中の担当がいる間だけ 5 秒おきに再描画する（いなくなったら止める）
let tickTimer: { cancel: () => void } | undefined
const ensureTicker = ($: any) => {
  if (tickTimer) return
  try {
    tickTimer = $.clock.every(5000, async () => {
      try {
        const list = await $.agent.list()
        if (!list.some((a: any) => RUNNING.includes(a.status))) {
          tickTimer?.cancel()
          tickTimer = undefined
          return
        }
        await update($, tickAtom, (n: number) => n + 1)
      } catch {
        // 次の周期でやり直す
      }
    })
  } catch {
    tickTimer = undefined
  }
}

// ---- Codex ジョブの監視 ----
// このセッションで頼んだ Codex ジョブ（running / queued）を、Codex プラグインの state.json から読む。失敗したら空
const readCodexJobs = async ($: any): Promise<CodexJob[]> => {
  try {
    const sessionId = (await $.session.id()) as string
    const now = (await $.clock.now()) as number
    const env = {
      CLAUDE_CONFIG_DIR: await $.env.get('CLAUDE_CONFIG_DIR'),
      USERPROFILE: await $.env.get('USERPROFILE'),
      HOME: await $.env.get('HOME'),
    }
    const root = codexStateRoot($.plugin.root, env)
    const entries = (await $.fs.list(root)) as { name: string; kind: string }[]
    const states: unknown[] = []
    for (const en of entries) {
      if (en.kind !== 'dir') continue
      try {
        const file = `${root}/${en.name}/state.json`
        const st = await $.fs.stat(file)
        if (now - st.mtimeMs > CODEX_FILE_MAX_AGE_MS) continue
        states.push(JSON.parse(await $.fs.read(file)))
      } catch {
        // 壊れた・読めない state.json は飛ばす
      }
    }
    return pickActiveCodexJobs(states, sessionId, now)
  } catch {
    return []
  }
}

const CODEX_POLL_MS = 5000
const CODEX_MIN_WATCH_MS = 60_000
const CODEX_EMPTY_LIMIT = 3
let codexTimer: { cancel: () => void } | undefined
let codexStartedAt = 0
let codexEmpty = 0
let codexSig = ''
const codexSignature = (jobs: CodexJob[]) => jobs.map(j => `${j.id}:${j.phase}`).join('|')

const stopCodexWatch = async ($: any) => {
  codexTimer?.cancel()
  codexTimer = undefined
  if (codexSig !== '') {
    codexSig = ''
    await update($, codexAtom, () => [])
  }
}
// 1 回読んで、中身（id と phase）が変わったときだけ atom を書く。実行中の間は経過時間用に tickAtom も動かす
const pollCodex = async ($: any) => {
  try {
    const jobs = await readCodexJobs($)
    const sig = codexSignature(jobs)
    if (sig !== codexSig) {
      codexSig = sig
      await update($, codexAtom, () => jobs)
    } else if (jobs.length > 0) {
      await update($, tickAtom, (n: number) => n + 1)
    }
    codexEmpty = jobs.length === 0 ? codexEmpty + 1 : 0
    const now = (await $.clock.now()) as number
    if (codexEmpty >= CODEX_EMPTY_LIMIT && now - codexStartedAt >= CODEX_MIN_WATCH_MS) await stopCodexWatch($)
  } catch {
    // 次の周期でやり直す
  }
}
// 監視を始める（動いていれば猶予をやり直すだけ）。最初の 1 回はすぐ読む
const startCodexWatch = async ($: any) => {
  try {
    codexStartedAt = (await $.clock.now()) as number
    codexEmpty = 0
    if (!codexTimer) {
      try {
        codexTimer = $.clock.every(CODEX_POLL_MS, () => pollCodex($))
      } catch {
        codexTimer = undefined
      }
    }
    await pollCodex($)
  } catch {
    // 監視できなくても他は止めない
  }
}
const isCodexCall = (x: any): boolean =>
  (x.tool === 'Agent' && x.subagent_type === 'codex:codex-rescue') ||
  (x.tool === 'Bash' && typeof x.command === 'string' && x.command.includes('codex-companion'))

let isInjected = false
const label = (on: boolean) => (on ? 'オン' : 'オフ')
const shorten = (t: string, n: number) => {
  const one = t.replace(/\s+/g, ' ').trim()
  return one.length > n ? one.slice(0, n - 1) + '…' : one
}

// 使用量の atom に書く（イベントフックだけで呼ぶ。失敗しても他を止めない）
const pickUsage = (u: any): UsageSnap | null =>
  u && u.context
    ? {
        context: u.context,
        rateLimits: u.rateLimits ?? [],
        ...(u.cost ? { cost: u.cost } : {}),
        ...(u.promptCache ? { promptCache: u.promptCache } : {}),
      }
    : null
const writeUsage = async ($: any, u: any) => {
  try {
    await update($, usageAtom, () => pickUsage(u))
  } catch {
    // 書けなくても続ける
  }
}
// 取得に失敗したら null（そのエリアだけ「データなし」になる）
const tryGet = async <T,>(f: () => Promise<T>): Promise<T | null> => {
  try {
    return await f()
  } catch {
    return null
  }
}

// ステータス行に出す使用量の文字列（空なら出さない）
let usageText = ''
const refreshUsage = async ($: any) => {
  let u: any = null
  try {
    u = await $.session.usage()
    usageText = formatUsage(u, await $.clock.now())
  } catch {
    usageText = ''
  }
  await writeUsage($, u)
}
const showStatus = ($: any, enabled: boolean) => {
  $.ui.status(`${TITLE}: ${label(enabled)}${usageText ? ` ｜ ${usageText}` : ''}`)
}

export const register: Register = on => {
  // 使用量が動いたらステータスを更新する
  on('session.measure', async ($, e, next) => {
    await writeUsage($, e)
    try {
      usageText = formatUsage(e, await $.clock.now())
      showStatus($, await read($, enabledAtom))
    } catch {
      // ステータス行の更新に失敗しても素通し
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'roles',
      description: 'モデルの役割分担を表示（on / off で切り替え）',
    })
    await $.command.register({
      name: 'buntan-usage',
      description: '使用量（5時間・週の上限、会話の長さ、費用）を表示',
    })
    await refreshUsage($)
    showStatus($, await read($, enabledAtom))
    void $.ui.open({ id: PANE, title: TITLE })
    // 前から動いている Codex ジョブがあれば監視を始める
    try {
      if ((await readCodexJobs($)).length > 0) await startCodexWatch($)
    } catch {
      // 素通し
    }
    return next(e)
  })

  on('command.run', { command: 'roles' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'off') await update($, enabledAtom, () => false)
    if (arg === 'on') {
      await update($, enabledAtom, () => true)
      isInjected = false // 次のメッセージでもう一度伝える
    }
    const enabled = await read($, enabledAtom)
    showStatus($, enabled)
    await $.ui.open({ id: PANE, title: TITLE })
    return {
      text: enabled
        ? '分担：オン\n・考える／考察／指示：メインのモデル（/model で Fable 5.2 か Opus 5.5 を選ぶ）\n・調べる … 担当：scout（Haiku 5.5）\n・コードを書く … 担当：coder（Sonnet 5.5）\n・難しいコード … 担当：Codex。返事が無いときは 担当：coder-pro（Opus 5.5）\n・確かめる … 担当：verifier（Haiku 5.5）\nオフにするには /roles off'
        : '役割分担はオフです。次のメッセージから、メインのモデルが調べものもコードも自分でやります。オンに戻すには /roles on',
    }
  })

  on('command.run', { command: 'buntan-usage' }, async $ => {
    const u = await $.session.usage()
    return { text: describeUsage(u, await $.clock.now()) }
  })

  // 新しい会話では、システムプロンプトに役割分担を入れる
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    if (!(await read($, enabledAtom))) return composed
    return {
      sections: [
        ...composed.sections.filter(s => s.id !== SECTION_ID),
        { id: SECTION_ID, text: ROLES, scope: 'session' as const },
      ],
    }
  })

  // 進行中の会話にはシステムプロンプトの変更が届かないので、
  // オン／オフが変わったあとの最初のメッセージに一度だけ添える
  let lastTold: boolean | undefined
  on('prompt.submit', async ($, e, next) => {
    if (e.command !== undefined) return next(e)
    // ネズミ：メッセージ送信で作業中にする（失敗してもメッセージは送る）
    try {
      await update($, mainBusyAtom, () => true)
      await update($, mainActivityAtom, () => null)
    } catch {
      // 絵が動かなくても続ける
    }
    // メインの履歴：1 ターン 1 件（失敗してもメッセージは送る）。description は役割分担の注入より前の元の文
    try {
      const now = (await $.clock.now()) as number
      const description = oneLine(e.text, 120)
      await update($, mainTurnsAtom, (list: MainTurn[]) =>
        [
          ...closeMainTurns(list, now, 'failed'),
          { id: `main-${now}`, description, startTime: now, toolCount: 0, status: 'running' as const },
        ].slice(-30),
      )
    } catch {
      // 記録できなくても続ける
    }
    const enabled = await read($, enabledAtom)
    showStatus($, enabled)
    if (enabled && !isInjected) {
      isInjected = true
      lastTold = true
      return next({ ...e, text: `${e.text}

<buntan-mods>
${ROLES}
</buntan-mods>` })
    }
    if (!enabled && lastTold === true) {
      lastTold = false
      return next({
        ...e,
        text: `${e.text}

<buntan-mods>
ユーザーが役割分担をオフにした。これ以降はコードも自分で書いてよい。
</buntan-mods>`,
      })
    }
    return next({ ...e, text: `${e.text}

[分担：${label(enabled)}]` })
  }).catch(($, e, next) => next(e)) // 失敗してもメッセージはそのまま送る

  // ネズミ：ユーザーが Stop を押したら作業中をやめる（turn.complete の aborted でも同じ）
  on('session.stop', async ($, e, next) => {
    try {
      await update($, mainBusyAtom, () => false)
      await update($, mainActivityAtom, () => null)
    } catch {
      // 素通し
    }
    // 走っているメインのターンがあれば failed で閉じる
    try {
      const now = (await $.clock.now()) as number
      await update($, mainTurnsAtom, (list: MainTurn[]) => closeMainTurns(list, now, 'failed'))
    } catch {
      // 素通し
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // サブエージェントの開始：agent.spawn の結果の agentId で running を追加
  on('agent.spawn', async ($, e, next) => {
    const res = await next(e)
    if (res.agentId !== undefined) {
      const id = res.agentId
      const job: Job = {
        id,
        agent: e.subagentType.replace(/^buntan-mods:/, ''),
        task: shorten(e.description || e.prompt, 40),
        state: 'running',
      }
      await update($, jobsAtom, list => [...list, job].slice(-30))
      // 担当が動き出したらパネルを開き直す（閉じられていても見えるように）
      void $.ui.open({ id: PANE, title: TITLE })
      ensureTicker($)
    }
    return res
  }).catch(($, e, next) => next(e)) // 記録に失敗しても担当は動かす

  // 入力欄の上の帯：ネズミ（走る／寝る）+ 吹き出し + 担当の 1 行 + パネルを開くボタン
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    // 帯が描き直されるよう、状態の atom を read する
    const [enabled, jobs, mainBusy, mainActivity, activity, codex] = await Promise.all([
      read($, enabledAtom),
      read($, jobsAtom),
      read($, mainBusyAtom),
      read($, mainActivityAtom),
      read($, activityAtom),
      read($, codexAtom),
    ])
    // 担当の実行中は agent.list を正とする。一覧が取れないときだけ jobs で判定する
    const agents = await tryGet(async () => (await $.agent.list()) as any[])
    const runs: { agent: string; task: string; id?: string }[] =
      agents !== null
        ? agents
            .filter(a => RUNNING.includes(a.status))
            .map(a => ({ agent: String(a.type ?? '').replace(/^buntan-mods:/, ''), task: String(a.description ?? ''), id: a.id }))
        : jobs.filter(j => j.state === 'running').map(j => ({ agent: j.agent, task: j.task }))
    const busy = !!e.props.isWorking || mainBusy || runs.length > 0
    // 3 状態：Claude 側が忙しければ run、そうでなく Codex が動いていれば wait、どちらでもなければ sleep
    const mode: 'run' | 'wait' | 'sleep' = busy ? 'run' : codex.length > 0 ? 'wait' : 'sleep'
    const nowMs = (await tryGet(async () => (await $.clock.now()) as number)) ?? Date.now()
    const running: RunningAgent[] = runs.map(r => {
      const act = r.id !== undefined ? activity[r.id] : undefined
      return {
        name: who(r.agent, false),
        task: r.task,
        ...(act ? { activity: { tool: act.tool, detail: act.detail } } : {}),
      }
    })
    const U: any = $.ui.resolve(e)
    const { Box, Button, Text, Svg } = U
    const hasSvg = e.surface !== 'terminal' && !!Svg
    // 幅：ネズミ分（約 14 桁）と吹き出しの枠・余白・隙間を引く
    const textW = Math.max(10, (e.props.bodyColumns ?? 80) - 19)
    // 吹き出し／おやすみ
    const says =
      mode === 'run'
        ? withCodexLine(mouseSaysCapped({ mainBusy: mainBusy || !!e.props.isWorking, mainActivity, running }, 3), codex, 3)
        : mode === 'wait'
          ? mouseSaysWait(codex, nowMs, 3)
          : []
    const sayBox = mode !== 'sleep' ? (
      <Box borderStyle="round" borderColor="#facc15" paddingX={1} flexDirection="column">
        {says.map(l => (
          <Text wrap="truncate-end">{clipWidth(oneLine(l, textW), textW)}</Text>
        ))}
      </Box>
    ) : (
      <Text dimColor>おやすみ中… すべて終わったチュー</Text>
    )
    // 担当の行
    let line
    const first = running.length ? runs[0] : undefined
    if (!enabled) {
      line = <Text dimColor>役割分担：オフ </Text>
    } else if (first) {
      const text =
        runs.length === 1
          ? `▶ ${who(first.agent)}「${first.task}」`
          : `▶ ${who(first.agent)}ほか ${runs.length - 1} 件`
      line = <Text color="yellow" wrap="truncate-end">{clipWidth(text, textW)} </Text>
    } else {
      const main = (await tryGet(async () => await $.session.model())) || 'メイン'
      line = <Text dimColor>考える・指示：メイン（{main}） </Text>
    }
    const mouse = hasSvg ? (
      <Svg
        source={mouseSvg(mode)}
        alt={mode === 'run' ? '走っているネズミ' : mode === 'wait' ? '起きて待っているネズミ' : '寝ているネズミ'}
        width={96}
        height={80}
        isInteractive
      />
    ) : (
      <Box width={12} flexDirection="column">
        {mouseFrame(mode, 0).map((r, i) => (
          <Text color={mode !== 'sleep' ? '#e5e7eb' : i === 0 ? '#93c5fd' : undefined} dimColor={mode === 'sleep' && i !== 0} wrap="truncate-end">
            {r}
          </Text>
        ))}
      </Box>
    )
    return (
      <Box gap={1}>
        {mouse}
        <Box flexDirection="column" flexGrow={1}>
          {sayBox}
          <Box>
            {line}
            <Button
              key="open"
              label="パネルを開く"
              onPress={() => $.ui.open({ id: PANE, title: TITLE })}
            />
          </Box>
        </Box>
      </Box>
    )
  })

  // サブエージェントの終了：turn.complete の agentId で突き合わせ
  on('turn.complete', async ($, e, next) => {
    const res = await next(e)
    if (e.agentId !== undefined) {
      const id = e.agentId
      const state: Job['state'] = e.reason === 'answer' ? 'done' : 'failed'
      // 完了のスナップショットを残す（失敗しても next の結果と jobs 更新は止めない）
      try {
        const endTime = (await $.clock.now()) as number
        const info = ((await $.agent.list()) as any[]).find(a => a.id === id)
        const toolCount = (await read($, activityAtom))[id]?.count
        let snap: AgentSnap | undefined
        if (info) {
          snap = {
            id,
            description: info.description,
            type: info.type,
            status: info.status,
            ...(info.model !== undefined ? { model: info.model } : {}),
            ...(info.effort !== undefined ? { effort: info.effort } : {}),
            tokenCount: info.tokenCount ?? 0,
            ...(info.cost ? { cost: { usd: info.cost.usd } } : {}),
            startTime: info.startTime,
            endTime,
            ...(typeof info.label === 'string' && info.label ? { label: oneLine(info.label, 120) } : {}),
            ...(toolCount !== undefined ? { toolCount } : {}),
          }
        } else {
          const job = (await read($, jobsAtom)).find(j => j.id === id)
          if (job)
            snap = {
              id,
              description: job.task,
              type: job.agent,
              status: state === 'done' ? 'completed' : 'failed',
              tokenCount: 0,
              startTime: endTime, // 開始時刻が分からない（経過時間は出さない）
              endTime,
              ...(toolCount !== undefined ? { toolCount } : {}),
            }
        }
        if (snap) {
          const s = snap
          await update($, finishedAtom, (list: AgentSnap[]) => [...list.filter(x => x.id !== id), s].slice(-30))
        }
      } catch {
        // 記録に失敗しても続ける
      }
      await update($, jobsAtom, list =>
        list.map(j => (j.id === id && j.state === 'running' ? { ...j, state } : j)),
      )
    } else {
      // メインの turn が終わった：メインは作業中ではなくなる（担当が走っていれば帯は走るまま）
      try {
        await update($, mainBusyAtom, () => false)
        await update($, mainActivityAtom, () => null)
      } catch {
        // 絵が動かなくても続ける
      }
      // メインの履歴：走っている 1 件を閉じる（answer なら completed、それ以外は failed）
      try {
        const endTime = (await $.clock.now()) as number
        const status = e.reason === 'answer' ? 'completed' : 'failed'
        await update($, mainTurnsAtom, (list: MainTurn[]) => closeMainTurns(list, endTime, status))
      } catch {
        // 記録できなくても続ける
      }
    }
    return res
  })

  // 使用回数の観察：入力は変えず、数えるのに失敗しても本来の呼び出しは止めない
  on('tool.call', async ($, e, next) => {
    let inUseName: string | undefined
    try {
      const x = e as any
      let key: 'skill' | 'agent' | 'mcp' | undefined
      let name: string | undefined
      if (x.tool === 'Skill') {
        key = 'skill'
        name = pluginOf(typeof x.skill === 'string' ? x.skill : undefined)
      } else if (x.tool === 'Agent') {
        key = 'agent'
        name = pluginOf(typeof x.subagent_type === 'string' ? x.subagent_type : undefined)
      } else if (typeof x.tool === 'string' && x.tool.startsWith('mcp__')) {
        key = 'mcp'
        name = mcpServerOf(x.tool)
      }
      if (key && name) {
        const k = key
        const n = name
        await update($, pluginUseAtom, (u: PluginUse) => ({
          ...u,
          [n]: { skill: 0, agent: 0, mcp: 0, ...u[n], [k]: (u[n]?.[k] ?? 0) + 1 },
        }))
        await update($, inUseAtom, (u: Record<string, number>) => ({ ...u, [n]: (u[n] ?? 0) + 1 }))
        inUseName = n
      }
    } catch {
      // 数えられなくても素通し
    }
    // 担当の直近の作業を残す（サブエージェント内の呼び出しだけ）
    try {
      const x = e as any
      if (typeof x.agentId === 'string') {
        const id: string = x.agentId
        const at = (await $.clock.now()) as number
        const tool = typeof x.tool === 'string' && x.tool.startsWith('mcp__') ? 'MCP' : String(x.tool)
        const detail = activityDetail(x)
        await update($, activityAtom, (a: Record<string, ActivityEntry>) => {
          const merged = { ...a, [id]: { tool, detail, at, count: (a[id]?.count ?? 0) + 1 } }
          return Object.fromEntries(Object.entries(merged).sort((p, q) => p[1].at - q[1].at).slice(-30))
        })
      } else {
        // メインの呼び出し：ネズミの吹き出し用に記録
        const at = (await $.clock.now()) as number
        const tool = typeof x.tool === 'string' && x.tool.startsWith('mcp__') ? 'MCP' : String(x.tool)
        const act: MainActivity = { tool, detail: activityDetail(x), at }
        await update($, mainActivityAtom, () => act)
        if (!(await read($, mainBusyAtom))) {
          await update($, mainBusyAtom, () => true)
        }
      }
    } catch {
      // 記録できなくても素通し
    }
    // メインの履歴：走っている 1 件のツール回数と最後のツールを更新
    try {
      const x = e as any
      if (typeof x.agentId !== 'string') {
        const tool = typeof x.tool === 'string' && x.tool.startsWith('mcp__') ? 'MCP' : String(x.tool)
        const lastTool = `${tool} ${activityDetail(x)}`.trim()
        await update($, mainTurnsAtom, (list: MainTurn[]) =>
          list.map(t => (t.status === 'running' ? { ...t, toolCount: t.toolCount + 1, lastTool } : t)),
        )
      }
    } catch {
      // 記録できなくても素通し
    }
    // Codex に渡した（担当の呼び出し / codex-companion の実行）なら、ジョブの監視を始める
    try {
      if (isCodexCall(e as any)) await startCodexWatch($)
    } catch {
      // 監視できなくても素通し
    }
    try {
      return await next(e)
    } finally {
      // 呼び出しが終わった：呼び出し中の数を戻す
      if (inUseName) {
        const n = inUseName
        try {
          await update($, inUseAtom, (u: Record<string, number>) => {
            const { [n]: c = 0, ...rest } = u
            return c > 1 ? { ...rest, [n]: c - 1 } : rest
          })
        } catch {
          // 戻せなくても素通し
        }
      }
    }
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const U = $.ui.resolve(e)
    const [enabled, jobs, pluginUse, usage, finished, activity, codex, inUse, mainBusy, mainTurns] = await Promise.all([
      read($, enabledAtom),
      read($, jobsAtom),
      read($, pluginUseAtom),
      read($, usageAtom),
      read($, finishedAtom),
      read($, activityAtom),
      read($, codexAtom),
      read($, inUseAtom),
      read($, mainBusyAtom),
      read($, mainTurnsAtom),
    ])
    await read($, tickAtom) // 再描画の合図
    const main = (await tryGet(async () => await $.session.model())) || 'メイン'
    const agents = await tryGet(async () => (await $.agent.list()) as any[])
    const commands = await tryGet(async () => await $.command.list())
    const now = (await tryGet(async () => await $.clock.now())) ?? Date.now()
    const agentsRunning = !!agents?.some(a => RUNNING.includes(a.status))
    if (agentsRunning) ensureTicker($)
    // いま使っているプラグイン：呼び出し中のもの・実行中の担当・実行中の Codex
    const activePlugins = new Set(Object.keys(inUse).filter(k => (inUse[k] ?? 0) > 0))
    for (const a of agents ?? []) {
      const p = RUNNING.includes(a.status) ? pluginOf(typeof a.type === 'string' ? a.type : undefined) : undefined
      if (p) activePlugins.add(p)
    }
    if (codex.length > 0) activePlugins.add('codex')
    return renderDashboard(U, {
      activePlugins: [...activePlugins],
      mainBusy,
      bodyColumns: e.props.bodyColumns,
      rows: e.viewport?.rows ?? 24,
      now,
      usage,
      finished,
      activity,
      agents,
      commands,
      codex,
      pluginUse,
      enabled,
      main,
      jobs,
      mainTurns,
      agentDefs: AGENTS,
      who: a => who(a),
    })
  })
}

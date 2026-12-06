export type Job = {
  id: string
  agent: string
  task: string
  state: 'running' | 'done' | 'failed'
}

export type MainTurn = {
  id: string
  description: string
  startTime: number
  endTime?: number
  toolCount: number
  lastTool?: string
  status: 'running' | 'completed' | 'failed'
}

export type PluginUse = Record<string, { skill: number; agent: number; mcp: number }>

declare module 'claude-code' {
  // session.start / session.measure で書く使用量（ペインはこれを読んで描く）
  export type UsageSnap = {
    context: SessionContextUsage
    rateLimits: SessionRateLimit[]
    cost?: SessionCost
    promptCache?: SessionPromptCache
  }

  // 完了したサブエージェントのスナップショット（agent.list から消えても残す）
  export type AgentSnap = {
    id: string
    description: string
    type: string
    status: string
    model?: string
    effort?: string | number
    tokenCount: number
    cost?: { usd: number }
    startTime: number
    endTime: number
    label?: string // いまの作業の要約（改行なし・120桁程度）
    toolCount?: number // ツール呼び出し回数
  }

  // 担当ごとの直近の作業（tool.call で記録）
  export type ActivityEntry = { tool: string; detail: string; at: number; count: number }

  // メインの直近のツール呼び出し（ネズミの吹き出し用。tool.call で記録）
  export type MainActivity = { tool: string; detail: string; at: number }

  // このセッションで頼んだ、実行中（running / queued）の Codex ジョブ（時刻は ms）
  export type CodexJob = { id: string; title: string; phase: string; startedAt: number; updatedAt: number }

  interface PluginState {
    'buntan-mods': {
      enabled: Shaped<boolean>
      jobs: Shaped<Job[]>
      pluginUse: Shaped<PluginUse>
      tick: Shaped<number>
      usage: Shaped<UsageSnap | null>
      finished: Shaped<AgentSnap[]>
      activity: Shaped<Record<string, ActivityEntry>>
      mainBusy: Shaped<boolean> // メインが作業中（prompt.submit で true、turn.complete / session.stop で false。帯のネズミが走るかの判定に使う）
      mainActivity: Shaped<MainActivity | null>
      inUse: Shaped<Record<string, number>> // プラグインごとの呼び出し中の数（tool.call の前後で増減。パネルの黄色表示用）
      mainTurns: Shaped<MainTurn[]> // メインの 1 ターン（prompt.submit から turn.complete まで）の履歴。最新 30 件
      codex: Shaped<CodexJob[]> // Codex の実行中ジョブ（監視タイマーが書く。帯とパネルが読む）
    }
  }
}

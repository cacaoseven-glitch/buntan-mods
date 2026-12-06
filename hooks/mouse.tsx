import type { CodexJob } from 'claude-code'
import { formatElapsed, oneLine } from './usage'

// ネズミのキャラクター：SVG（desktop / vscode / mobile）、ASCII のコマ（terminal 用。半角、1 行 12 桁、4 行固定）、吹き出しの文
export const MOUSE_W = 12
export const MOUSE_ROWS = 4
const PAD = (s: string) => s.padEnd(MOUSE_W).slice(0, MOUSE_W)
const mod = (n: number, m: number) => ((Math.trunc(n) % m) + m) % m

const RUN_A = ['    ()_()', ' =~~(o.o )', '    /> >'].map(PAD)
const RUN_B = ['    ()_()', ' -~~(o.o )', '     < <\\'].map(PAD)
const GROUND = '_ . '.repeat(8)
const SLEEP_Z = ['        z', '       z Z', '      z Z z'].map(PAD)
const SLEEP_BODY = ['    ()_()', '   (-.- )~~', '   (")(")'].map(PAD)

const WAIT_A = ['    ()_()...', '   (o.o )', '    /> >|'].map(PAD)
const WAIT_B = ['    ()_()...', '   (o.o )', '    /> >/'].map(PAD)

export type MouseKind = 'run' | 'sleep' | 'wait'

// 地面：frame ごとに 1 桁ずつ左へ流れる（周期 4）
export const mouseGround = (frame: number): string => GROUND.slice(mod(frame, 4)).slice(0, MOUSE_W)

// 走る：コマ A/B を交互に + 地面。寝る：z が 3 コマで浮かぶ（frozen なら止め絵＝z が最大）。terminal では frame 0 の止め絵だけ使う
export function mouseFrame(kind: MouseKind, frame: number, frozen = false): string[] {
  if (kind === 'wait') return [...(mod(frame, 2) === 0 ? WAIT_A : WAIT_B), mouseGround(0)]
  if (kind === 'sleep') return [frozen ? SLEEP_Z[2]! : SLEEP_Z[mod(frame, 3)]!, ...SLEEP_BODY]
  return [...(mod(frame, 2) === 0 ? RUN_A : RUN_B), mouseGround(frame)]
}

// ---- 吹き出しの文 ----
export type MainActivity = { tool: string; detail: string; at: number }
export type RunningAgent = { name: string; task: string; activity?: { tool: string; detail: string } }
export type MouseSayInput = { mainBusy: boolean; mainActivity: MainActivity | null; running: RunningAgent[] }

export function toolPhrase(tool: string, detail: string): string {
  if (detail) {
    switch (tool) {
      case 'Read': return `${detail} を読んでるチュー！`
      case 'Edit':
      case 'Write': return `${detail} を書き直してるチュー！`
      case 'Bash': return `コマンド『${detail}』を走らせてるチュー！`
      case 'Grep':
      case 'Glob': return `『${detail}』を探してるチュー！`
      case 'Agent': return `担当に『${detail}』を頼んだチュー！`
      case 'Skill': return `スキル ${detail} を使ってるチュー！`
      case 'WebFetch': return `${detail} を見に行ってるチュー！`
      case 'MCP': return `${detail} を使ってるチュー！`
    }
  }
  return `${tool || 'ツール'} を使ってるチュー！`
}

// 吹き出しを max 行以内にする：超えるぶんは「ほか N 体も走ってるチュー」の 1 行にまとめる
export function mouseSaysCapped(input: MouseSayInput, max = 3): string[] {
  const lines = mouseSays(input)
  if (lines.length <= max) return lines
  const shownAgents = Math.max(0, max - 1 - (input.mainBusy ? 1 : 0))
  const rest = input.running.length - shownAgents
  return [...lines.slice(0, max - 1), `ほか ${rest} 体も走ってるチュー`]
}

export function mouseSays(input: MouseSayInput): string[] {
  const lines: string[] = []
  if (input.mainBusy) {
    const a = input.mainActivity
    lines.push(a ? toolPhrase(a.tool, a.detail) : '考え中だチュー…')
  }
  const shown = input.running.slice(0, 2)
  for (const r of shown) {
    const now = r.activity ? `（いま：${`${r.activity.tool} ${r.activity.detail}`.trim()}）` : ''
    lines.push(`${r.name} が『${oneLine(r.task, 40)}』をやってるチュー${now}`)
  }
  if (input.running.length > 2) lines.push(`ほか ${input.running.length - 2} 体も走ってるチュー`)
  if (lines.length === 0) lines.push('がんばってるチュー！')
  return lines
}

// Codex 待ちの吹き出し（3 行以内）：1 行目の挨拶 + ジョブ（最大 2 件。3 件以上は 1 件 + 「ほか N 件」）
export function mouseSaysWait(codex: CodexJob[], now: number, max = 3): string[] {
  const lines = ['Codex が作業中だチュー。起きて待ってるチュー！']
  const room = Math.max(0, max - 1)
  const shown = codex.length <= room ? codex.length : Math.max(0, room - 1)
  for (const j of codex.slice(0, shown)) lines.push(`・${j.title} ${j.phase}（${formatElapsed(Math.max(0, now - j.startedAt))}）`)
  if (codex.length > shown && room > 0) lines.push(`ほか ${codex.length - shown} 件`)
  return lines.slice(0, max)
}

// 走っている吹き出しの最後に、Codex も動いていることを足す（max 行に収まるときだけ）
export function withCodexLine(lines: string[], codex: CodexJob[], max = 3): string[] {
  if (codex.length === 0 || lines.length >= max) return lines
  return [...lines, `Codex も作業中だチュー（${codex[0]!.phase}）`]
}

// ---- SVG のネズミ（viewBox 120x100・透明背景・パスだけ。<text> / <image> / 外部参照なし） ----
const C = { body: '#8fd3f4', line: '#2f6f9f', ear: '#f9b8cc', nose: '#f08aa8', mouth: '#e0566f', tongue: '#f9a3b5', glove: '#ffffff', stick: '#8b5a2b', wind: '#9ca3af', z: '#93c5fd', eye: '#1e3a5f' }
const OUT = `stroke="${C.line}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"`
const anim = (type: string, values: string, dur: string, extra = '') =>
  `<animateTransform attributeName="transform" type="${type}" values="${values}" dur="${dur}" repeatCount="indefinite" ${extra}/>`
const rot = (a: number, cx: number, cy: number) => `${a} ${cx} ${cy}`
const swing = (a: number, cx: number, cy: number, dur: string, extra = '') =>
  anim('rotate', `${rot(a, cx, cy)};${rot(-a, cx, cy)};${rot(a, cx, cy)}`, dur, extra)
const eye = (cx: number, cy: number, rx: number, ry: number) =>
  `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#ffffff" stroke="${C.line}" stroke-width="1.6"/>` +
  `<ellipse cx="${cx + 1.4}" cy="${cy + 0.8}" rx="${rx * 0.66}" ry="${ry * 0.74}" fill="#111827"/>` +
  `<circle cx="${cx + 2.6}" cy="${cy - 1.8}" r="${rx * 0.28}" fill="#ffffff"/>` +
  `<circle cx="${cx - 0.6}" cy="${cy + 2.6}" r="${rx * 0.14}" fill="#ffffff"/>`
const ear = (cx: number, cy: number, r: number) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${C.body}" ${OUT}/><circle cx="${cx}" cy="${cy + 0.5}" r="${r * 0.62}" fill="${C.ear}"/>`
const glove = (cx: number, cy: number, r: number) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${C.glove}" ${OUT}/>`
const wind = (y: number, begin: string) =>
  `<g><line x1="14" y1="${y}" x2="28" y2="${y}" stroke="${C.wind}" stroke-width="2.2" stroke-linecap="round"/>` +
  anim('translate', '8 0;-12 0', '0.6s', `begin="${begin}"`) +
  `<animate attributeName="opacity" values="0.9;0" dur="0.6s" begin="${begin}" repeatCount="indefinite"/></g>`
const dust = (cx: number, begin: string) =>
  `<circle cx="${cx}" cy="91" r="1" fill="#d1d5db" opacity="0">` +
  `<animate attributeName="r" values="1;6" dur="0.8s" begin="${begin}" repeatCount="indefinite"/>` +
  `<animate attributeName="opacity" values="0.8;0" dur="0.8s" begin="${begin}" repeatCount="indefinite"/></circle>`
const leg = (hx: number, a: number) =>
  `<g><rect x="${hx - 4.5}" y="68" width="9" height="19" rx="4.5" fill="${C.body}" ${OUT}/>` +
  `<ellipse cx="${hx + 3}" cy="88" rx="7.5" ry="3.8" fill="${C.glove}" ${OUT}/>${swing(a, hx, 70, '0.4s')}</g>`

const runSvg = () =>
  `<g>${wind(40, '0s')}${wind(52, '0.2s')}${wind(64, '0.4s')}${dust(36, '0s')}${dust(30, '0.4s')}` +
  `<ellipse cx="56" cy="93" rx="24" ry="3" fill="#000000" opacity="0.14"/>` +
  `<g>${anim('translate', '0 0;0 -4;0 0', '0.4s')}` +
  // しっぽ
  `<g><path d="M36 66 C22 70 12 58 20 46" fill="none" stroke="${C.line}" stroke-width="3" stroke-linecap="round"/>${swing(10, 36, 66, '0.6s')}</g>` +
  // 足（逆位相）
  leg(46, 25) + leg(62, -25) +
  // 後ろの手
  `<g><path d="M46 62 L33 68" fill="none" stroke="${C.line}" stroke-width="9" stroke-linecap="round"/><path d="M46 62 L33 68" fill="none" stroke="${C.body}" stroke-width="6" stroke-linecap="round"/>${glove(32, 69, 5.5)}${swing(10, 46, 62, '0.4s')}</g>` +
  // 体
  `<ellipse cx="56" cy="64" rx="20" ry="17" fill="${C.body}" ${OUT}/>` +
  // 耳と頭
  ear(52, 19, 12) + ear(83, 17, 12) +
  `<ellipse cx="70" cy="38" rx="27" ry="22" fill="${C.body}" ${OUT}/>` +
  `<circle cx="61" cy="47" r="5" fill="${C.ear}" opacity="0.85"/>` +
  eye(68, 33, 5.6, 7.2) + eye(85, 33, 5.2, 6.8) +
  `<ellipse cx="95" cy="40" rx="3.6" ry="2.8" fill="${C.nose}" ${OUT}/>` +
  `<path d="M73 46 Q84 50 94 46 Q92 61 83 61 Q75 61 73 46 Z" fill="${C.mouth}" ${OUT}/>` +
  `<ellipse cx="83" cy="57" rx="4.8" ry="3" fill="${C.tongue}"/>` +
  // 指し棒を持つ手
  `<g><path d="M70 63 L89 58" fill="none" stroke="${C.line}" stroke-width="9" stroke-linecap="round"/><path d="M70 63 L89 58" fill="none" stroke="${C.body}" stroke-width="6" stroke-linecap="round"/>` +
  `<line x1="87" y1="66" x2="113" y2="29" stroke="${C.stick}" stroke-width="2.4" stroke-linecap="round"/>` +
  `<circle cx="113.6" cy="28" r="2.6" fill="#ffffff" stroke="${C.stick}" stroke-width="1"/>` +
  glove(91, 58, 6) + swing(8, 70, 63, '0.8s') + `</g>` +
  `</g></g>`

const zShape = (x: number, y: number, dx: number, dy: number, s0: number, s1: number, begin: string) =>
  `<g transform="translate(${x} ${y})"><g>${anim('translate', `0 0;${dx} ${dy}`, '3s', `begin="${begin}"`)}<g>${anim('scale', `${s0};${s1}`, '3s', `begin="${begin}"`)}` +
  `<path d="M0 0 H10 L0 12 H10" fill="none" stroke="${C.z}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" opacity="0">` +
  `<animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.2;0.7;1" dur="3s" begin="${begin}" repeatCount="indefinite"/></path></g></g></g>`

const sleepSvg = () =>
  `<g><ellipse cx="58" cy="93" rx="46" ry="3" fill="#000000" opacity="0.14"/>` +
  // 指し棒（横に置く）
  `<line x1="46" y1="96.5" x2="110" y2="96.5" stroke="${C.stick}" stroke-width="2.4" stroke-linecap="round"/><circle cx="111" cy="96.5" r="2.4" fill="#ffffff" stroke="${C.stick}" stroke-width="1"/>` +
  `<g transform="translate(0 92)"><g>${anim('scale', '1 1;1 1.04;1 1', '2.6s')}<g transform="translate(0 -92)">` +
  `<ellipse cx="48" cy="72" rx="34" ry="20" fill="${C.body}" ${OUT}/>` +
  ear(73, 56, 9.5) + ear(95, 57, 9.5) +
  `<ellipse cx="83" cy="73" rx="24" ry="19" fill="${C.body}" ${OUT}/>` +
  `<circle cx="68" cy="79" r="4.6" fill="${C.ear}" opacity="0.85"/><circle cx="98" cy="79" r="4.6" fill="${C.ear}" opacity="0.85"/>` +
  `<path d="M70 71 Q74 76 78 71" fill="none" stroke="${C.eye}" stroke-width="2.2" stroke-linecap="round"/>` +
  `<path d="M88 71 Q92 76 96 71" fill="none" stroke="${C.eye}" stroke-width="2.2" stroke-linecap="round"/>` +
  `<ellipse cx="83" cy="76" rx="3" ry="2.3" fill="${C.nose}" ${OUT.replace('stroke-width="2"', 'stroke-width="1.2"')}/>` +
  `<path d="M78 80 Q83 84 88 80" fill="none" stroke="${C.line}" stroke-width="1.8" stroke-linecap="round"/>` +
  glove(58, 86, 5.5) +
  `<path d="M16 76 C4 88 20 98 42 93" fill="none" stroke="${C.line}" stroke-width="3" stroke-linecap="round"/>` +
  `</g></g></g>` +
  zShape(94, 50, 8, -26, 0.5, 0.9, '0s') + zShape(94, 50, 8, -26, 0.7, 1.2, '1s') + zShape(94, 50, 8, -26, 0.9, 1.5, '2s') +
  `</g>`

// 起きて待つ：立って目を開け、ときどき瞬き。つま先をトントン、指し棒を床について揺らし、頭の右上に「…」
const blinkEye = (cx: number, cy: number, rx: number, ry: number, begin: string) =>
  `<g transform="translate(${cx} ${cy})"><g>${anim('scale', '1 1;1 1;1 0.1;1 1;1 1', '3.5s', `keyTimes="0;0.9;0.93;0.96;1" begin="${begin}"`)}` +
  `<g transform="translate(${-cx} ${-cy})">${eye(cx, cy, rx, ry)}</g></g></g>`
const standLeg = (hx: number, tap: boolean) => {
  const foot = `<ellipse cx="${hx + 3}" cy="88" rx="7.5" ry="3.8" fill="${C.glove}" ${OUT}/>`
  return (
    `<g><rect x="${hx - 4.5}" y="68" width="9" height="19" rx="4.5" fill="${C.body}" ${OUT}/>` +
    (tap ? `<g>${foot}${anim('rotate', `0 ${hx - 2} 90;-14 ${hx - 2} 90;0 ${hx - 2} 90`, '0.6s')}</g>` : foot) +
    `</g>`
  )
}
const waitDot = (cx: number, begin: string) =>
  `<circle cx="${cx}" cy="14" r="2.4" fill="#94a3b8" opacity="0">` +
  `<animate attributeName="opacity" values="0;1;1;0;0" keyTimes="0;0.15;0.7;0.85;1" dur="1.5s" begin="${begin}" repeatCount="indefinite"/></circle>`

const waitSvg = () =>
  `<g><ellipse cx="56" cy="93" rx="26" ry="3" fill="#000000" opacity="0.14"/>` +
  waitDot(101, '0s') + waitDot(108, '0.3s') + waitDot(115, '0.6s') +
  // 指し棒（床について揺らす。つかんでいる手のあたりが支点）
  `<g><line x1="103" y1="49" x2="107" y2="92" stroke="${C.stick}" stroke-width="2.4" stroke-linecap="round"/>` +
  `<circle cx="102.8" cy="48" r="2.6" fill="#ffffff" stroke="${C.stick}" stroke-width="1"/>${swing(3, 101, 62, '2.2s')}</g>` +
  `<g>${anim('translate', '0 0;0 -1;0 0', '2.4s')}` +
  // しっぽ（ゆっくり）
  `<g><path d="M36 66 C22 70 12 58 20 46" fill="none" stroke="${C.line}" stroke-width="3" stroke-linecap="round"/>${swing(6, 36, 66, '2.4s')}</g>` +
  // 足（後ろは立つだけ、前はつま先トントン）
  standLeg(46, false) + standLeg(62, true) +
  // 後ろの手（たらす）
  `<g><path d="M46 62 L40 76" fill="none" stroke="${C.line}" stroke-width="9" stroke-linecap="round"/><path d="M46 62 L40 76" fill="none" stroke="${C.body}" stroke-width="6" stroke-linecap="round"/>${glove(40, 78, 5.5)}</g>` +
  // 体
  `<ellipse cx="56" cy="64" rx="20" ry="17" fill="${C.body}" ${OUT}/>` +
  // 耳と頭
  ear(52, 19, 12) + ear(83, 17, 12) +
  `<ellipse cx="70" cy="38" rx="27" ry="22" fill="${C.body}" ${OUT}/>` +
  `<circle cx="61" cy="47" r="5" fill="${C.ear}" opacity="0.85"/>` +
  blinkEye(68, 33, 5.6, 7.2, '0s') + blinkEye(85, 33, 5.2, 6.8, '0s') +
  `<ellipse cx="95" cy="40" rx="3.6" ry="2.8" fill="${C.nose}" ${OUT}/>` +
  `<path d="M79 49 Q85 53 91 49" fill="none" stroke="${C.line}" stroke-width="1.8" stroke-linecap="round"/>` +
  // 指し棒を持つ手
  `<g><path d="M70 63 L96 62" fill="none" stroke="${C.line}" stroke-width="9" stroke-linecap="round"/><path d="M70 63 L96 62" fill="none" stroke="${C.body}" stroke-width="6" stroke-linecap="round"/>${glove(100, 62, 6)}</g>` +
  `</g></g>`

// ネズミの SVG 文字列（Svg 要素の source にそのまま渡せる純ベクター）
export function mouseSvg(state: MouseKind): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100" width="120" height="100">${state === 'run' ? runSvg() : state === 'wait' ? waitSvg() : sleepSvg()}</svg>`
}

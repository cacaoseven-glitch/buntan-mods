# 分担Mods（buntan-mods）

Claude Code の mod です。モデルごとに役割を分け、仕事ごとに「足りる中でいちばん安いモデル」へ渡します。あわせて、使用量とサブエージェントの様子が分かるダッシュボードと、入力欄の上で走ったり寝たりするネズミのキャラクターを表示します。

## インストール

Claude Code のターミナルのプロンプトで：

```
/plugin install buntan-mods --marketplace cacaoseven-glitch/buntan-mods
```

マーケットプレイスの追加を聞かれたら `y`、続けてインストール先（スコープ）を選びます。

シェルから入れる場合：

```
claude plugin install buntan-mods --marketplace cacaoseven-glitch/buntan-mods
```

インストール後、Claude Code を再起動すると有効になります。

## できること

### 役割分担

- 考える・指示を出す：メインのモデル（Fable 5.2 や Opus 5.5 を想定）
- 調べる：`scout`（Haiku）
- コードを書く：`coder`（Sonnet）
- 難しいコード：`codex:codex-rescue`（Codex。別途 Codex プラグインが必要）。返事が無いときは `coder-pro`（Opus）
- 確かめる：`verifier`（Haiku）

`/roles off` で役割分担をオフ、`/roles on` でオンに戻します。

### 入力欄の上のネズミ

- 作業中：ネズミが走り、何をしているかを吹き出しで話します（例：「register.tsx を読んでるチュー！」）。
- Codex に渡した作業を待っている間は、起きて待ちます。
- 終わったら：丸まって寝ます。
- デスクトップアプリなどでは SVG のアニメーション、ターミナルでは文字のネズミで表示します。

### ダッシュボード（パネル）

入力欄の上の「パネルを開く」から開けます。

1. トークン：5時間枠・週の枠・コンテキスト窓の残り、リセットまでの時間、推定コスト（概算）
2. 分担Mods：役割分担のオン／オフ、担当表と回数
3. 使っているプラグイン：読み込み済みのプラグインと、スキル・担当・MCP の使用回数
4. サブエージェント：料金・トークン・経過時間、実行中と完了の一覧（1 体ずつ「いま」の作業と要約つき）

### コマンド

- `/roles`：役割分担の表示と切り替え（`on` / `off`）
- `/buntan-usage`：使用量の説明を表示

## 注意

- 表示する料金はクライアント側の推定（概算）で、請求額ではありません。
- `codex:codex-rescue` を使うには、Codex のプラグインが別途必要です。無い場合は `coder-pro` が代わりを務めます。

## ライセンス

MIT License（[LICENSE](LICENSE)）

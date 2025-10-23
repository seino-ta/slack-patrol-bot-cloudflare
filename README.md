# Slack Patrol Bot

Slack Events API と Cloudflare Workers で動作する監視 Bot です。まずはメンション抜け時に注意を送る最小構成で動作させ、必要に応じてクールダウンや連投検知（Cloudflare KV 利用）を後付けできます。

## 必要要件
- Slack ワークスペース管理権限（Bot の作成・イベント購読設定ができること）
- Cloudflare アカウント
- Node.js 18 以上 / npm 8 以上
- Wrangler CLI (`npm install -g wrangler` または `npx wrangler` で利用)

## セットアップ手順
以下の順番で進めるとスムーズです。

### 1. 依存関係をインストール
```bash
npm install
```

### 2. Slack アプリの準備s
1. [https://api.slack.com/apps](https://api.slack.com/apps) で`Create New App` をクリック。  
  ![Slack app create](docs/images/create-app.png)  
2. `From a scratch` を選択する。  
  ![Select From a scratch](docs/images/create-app-from-scratch.png)
3. 任意のアプリ名と`Workspace` を選択し、 `Create App` をクリックする。  
  ![Input app name and select workspace](docs/images/input-app-name-and-select-workspace.png)
4. メニューから `OAuth & Permissions` を選択し、`Scopes` の Bot Token Scopes に `chat:write`, `channels:history` を追加する  
  ![Set bot scopes](docs/images/set-bot-scopes.png)
5. メニューから `Install App` を選択して `Install to Workspaceの名前` をクリックする。  
  ![Install App](docs/images/install-app.png)
6. `許可する` をクリックする。  
  ![Install App Allow](docs/images/install-app-allow.png)
7. `Copy` をクリックしてその値を控える。※後述のSLACK_BOT_TOKENに利用  
  ![Get bot user token](docs/images/get-bot-user-token.png)
8. メニューから `Basic Information` を選択し、`Signing Secret` の 値をコピーする※後述のSLACK_SIGNING_SECRETに利用  
  ![Get singing token](docs/images/get-signing-token.png)
9. `@Slack Patrol` でメンションをする。※もしくは `/invite @Slack Patrol`  
  ![Mention app](docs/images/mention-app.png)
10. `追加する` をクリックする。  
  ![Add bot](docs/images/add-bot.png)
11. アプリが追加されたことを確認する。  
  ![Invite app result](docs/images/invite-app-result.png)

### 3. Cloudflareの設定とデプロイ
#### ログインと設定反映
```bash
npx wrangler login
npx wrangler secret put SLACK_BOT_TOKEN
npx wrangler secret put SLACK_SIGNING_SECRET
```
Workerがない場合作成のダイアログが出るため[y]でWorkerを作成する
>here doesn't seem to be a Worker called "XXXXX". Do you want to create a new Worker with that name and add secrets to it?  

#### `config.json` を利用する場合
`config.json` をそのまま使う場合は、JSON をそのまま `CONFIG_JSON` シークレットとして登録します。既定では `mode: "include"` かつ `channels` が空のため、設定を登録しない限りどのチャンネルも監視されません。実運用では監視したいチャンネル ID を `channels` に記入したうえで登録してください。
```bash
npx wrangler secret put CONFIG_JSON < config.json
```
`mode: "include"` で列挙したチャンネルのみを監視、`mode: "exclude"` で指定チャンネルを除外します。`cooldown_sec_*` や `flood_*` を `0` にすると該当ルールのクールダウン／連投判定は無効になります。

#### `message.json` を利用する場合
`message.json` をそのまま使う場合は、JSON をそのまま `MESSAGE_JSON` シークレットとして登録します。
```bash
npx wrangler secret put MESSAGES_JSON < messages.json
```


#### （任意）クールダウン・連投検知を有効化
メンション注意のみでよければこのステップは不要です。クールダウンや連投検知を使いたい場合は Cloudflare KV を設定します。
1. ネームスペースを作成
   ```bash
   npx wrangler kv namespace create slack-patrol-cooldown
   npx wrangler kv namespace create slack-patrol-history
   ```
2. 発行された `id`/`preview_id` を `wrangler.toml` のコメントになっている `[[kv_namespaces]]` に記入し、コメントを外します。

####  Workers をデプロイしてエンドポイント URL を取得
```bash
npm run deploy
```
デプロイ後に表示される `https://<ワーカー名>.<アカウント>.workers.dev/` が Slack の Request URL になります。（後から Cloudflare ダッシュボード > Workers & Pages でも確認できます）

### 4. Slack Events API を有効化
Slack アプリの **Event Subscriptions** を ON にし、Request URL に手順 3のデプロイで で得た URL を設定  
`Request URL`の 箇所に `Verified` が表示されることを確認する  
Subscribe to bot eventsに `message.channels` イベント追加し `Save Changes`をクリックする  
![Set subscription](docs/images/set-event-subscription.png)

これでメンション抜けの投稿に対して `chat.postEphemeral` で注意が送信されるようになります。Bot は監視対象のすべてのチャンネルに参加している必要があります。

### 7. ローカル開発・テスト（任意）
- ローカルで Miniflare を起動: `npm run dev`
- ユニット／統合テスト実行: `npm test`

### `config.json`
- `mode`：`"include"`（指定チャンネルのみ監視）または `"exclude"`（指定チャンネル以外を監視）。Bot を複数チャンネルに入れる場合は include 指定が安全。
- `channels`：監視対象または除外対象のチャンネル ID 配列。Public/Private いずれも `C...` 形式（Private は `G...`）。Bot を必ず招待。
- `cooldown_sec_user`：同一ユーザーに再注意するまでの最小秒数。短くすると連続注意が増えるので検証時以外は数分以上推奨。
- `cooldown_sec_channel`：同一チャンネル全体への注意クールダウン。大きめにすると通知スパムを防げる。
- `flood_window_sec`：連投判定で参照する過去秒数。短くすると瞬間的な連投のみに反応。
- `flood_max_posts`：`flood_window_sec` 内の投稿閾値。指定値以上で連投注意。
- `rules.no_mention`：`true` で @なし判定を有効化。`false` にすれば無効。
- `rules.non_thread_reply`：スレッド外返信ヒューリスティックの有効／無効。
- `rules.flood`：連投判定の有効／無効。
- `logging.enabled`：`false` にするとロガーを完全に停止します。未指定時は有効。
- `logging.level`：既定のログレベル。`error` / `warn` / `info` / `debug` のいずれか。環境変数 `LOG_LEVEL` による指定がある場合はそちらが優先されます。
- `logging.file`：ログ出力先ファイル。相対パスはプロジェクトルート基準で解釈され、存在しない場合は起動時に作成されます。
- `logging.include_message`：`true` でログへメッセージ本文（先頭120文字）を含めます。指定が無い／`false` の場合は本文を記録しません。

#### 設定サンプル
```json
{
  "mode": "exclude",
  "channels": ["CGEN12345"],   // 例: 雑談チャンネルだけ監視対象外にする
  "cooldown_sec_user": 120,    // 2分で再通知許可
  "cooldown_sec_channel": 900, // チャンネル全体は15分に1回まで
  "flood_window_sec": 30,
  "flood_max_posts": 4,
  "rules": {
    "no_mention": true,
    "non_thread_reply": false, // スレッド判定だけ無効化
    "flood": true
  },
  "logging": {
    "enabled": true,
    "file": "logs/app.log",
    "level": "info",
    "include_message": false
  }
}
```

### `messages.json`
- `no_mention`：@無し投稿時に表示する文言。
- `non_thread_reply`：スレッド誘導のメッセージ。
- `flood`：連投注意メッセージ。

## 料金・上限の目安
- Workers Free プランでは 1 日 100,000 リクエスト、1 日 100,000 KV リード、1 日 1,000 KV ライトが無料枠です。監視対象チャンネル数や投稿頻度が多い場合は有料プラン（$5/月〜）を検討してください。
- `chat.postEphemeral` の API 呼び出しやログ用 Webhook 送信も Workers リクエストとしてカウントされます。
- KV を利用しない構成では上記の KV 上限は関係しませんが、クールダウンや連投検知を有効にすると KV ライトが増える点に注意してください。

## 注意事項
- KV を設定していない場合、Slack から同じイベントが再送されると警告が重複する可能性があります。
- Workers Free プランは 1 日 100,000 リクエストまで無料です。Free 枠内であれば追加コストなく動作します。
- クールダウンや連投検知を有効化すると KV のリクエスト数が増えます。無料枠を超えないよう Cloudflare ダッシュボードで使用量を確認してください。

## テスト
```bash
npm test
```
- `tests/rules.test.js`: ルール判定のユニットテスト
- `tests/worker.integration.test.js`: 署名検証とメンション警告の統合テスト

## 参考コマンド
- メンション監視のみ有効化した状態で再デプロイ: `npm run deploy`
- シークレットの確認: `npx wrangler secret list`
- 旧設定を更新したい場合: `npx wrangler secret put CONFIG_JSON`

## プロジェクト構成
```
.
├── README.md
├── .gitignore
├── .env.example
├── config.json            # CONFIG_JSON として登録
├── messages.json          # 注意メッセージを上書きしたい場合に使用
├── package.json / package-lock.json
├── wrangler.toml          # Workers 設定と環境変数テンプレート
├── src/
│   ├── worker.js          # Cloudflare Workers エントリーポイント
│   ├── config/defaults.js
│   ├── handlers/
│   │   ├── rulesExecutor.js
│   │   └── slackEvents.js
│   ├── services/
│   │   ├── slackApi.js
│   │   └── storage.js
│   └── utils/             # mention / flood / cooldown / reply などのヘルパー
├── tests/
│   ├── rules.test.js
│   └── worker.integration.test.js
└── tmp/                   # デプロイ時の Wrangler ログ等（.gitignore 済）
```

# 其他角色

[寫一個 tracker plugin](/zh/extend/tracker-plugin)已經把 tracker 講得很細。這篇講剩下四種：store、runner、auth、source。每一種會說 plugin 一定要提供什麼，並指出一個值得翻來看的內建 plugin。

每個角色都是 `definePlugin` 裡的一個工廠函式，拿到的參數都是 `(ctx, options)`，跟 [Plugin 是什麼](/zh/extend/plugins)講的一樣。完整的契約在 `@souzu/core` 的型別裡，每個方法都有註解。

## Store

store plugin 存的是 Souzu 自己的狀態。engine 啟動時只會開它一次，而且在 tracker 之前，因為 tracker 的設定就存在 store 裡。

```ts
export default definePlugin({
  name: 'souzu-plugin-mystore',
  apiVersion: 1,
  store: async (ctx, options) => {
    // open the database, run your migrations, return a StorePort
  },
})
```

資料放哪裡、怎麼存，全是 plugin 自己的事。engine 不寫任何 SQL，也不會替你跑 migration。`@souzu/sqlite` 開的是 `<dataDir>/store.db`，`@souzu/postgres` 連 `options.url`，表建在連線落到的那個 schema。

`StorePort` 方法很多，不過可以分成幾組：

| 分類               | 方法                                                                                                                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run                | `createRun`、`getRun`、`renewLease`、`touch`、`recordSession`、`recordProcess`、`recordDenials`、`report`、`bumpProduced`、`finishRun`、`requestCancel`、`liveRuns`、`runsFor`、`latestRunsEndedIn` |
| 暫停旗標           | `isPaused`、`setPaused`                                                                                                                                                                             |
| 設定               | `latestSettings`、`saveSettings`、`settingsHistory`                                                                                                                                                 |
| 共用 key 的 status | `unitStatuses`、`setUnitStatus`                                                                                                                                                                     |
| source 的對應      | `sourceLinks`、`saveSourceLink`                                                                                                                                                                     |
| 帳號               | `createAccount`、`getAccount`、`findAccount`、`findAccountByExternalId`、`listAccounts`、`updateAccount`、`passwordHash`、`setPasswordHash`、`deleteAccount`                                        |
| session、token     | `createSession`、`getSession`、`deleteSession`、`createApiToken`、`apiTokenByHash`、`apiTokensOf`、`deleteApiToken`                                                                                 |

有幾條規則很容易漏掉：

- store 裡所有的時間都從 `ctx.clock` 蓋。
- 同一個 target 同時最多一個還活著的 Run。target 已經有的話，`createRun` 要丟 `RunConflict`。
- 全新的 store 是暫停的。`isPaused` 在有人恢復 engine 之前都是 true，重啟之後也一樣。
- `saveSettings` 是對 `latestSettings` 給的版本做 compare-and-set。中間有別人存過，就丟 `SettingsConflict`。每份設定各自從 1 開始往上數版本。
- `setUnitStatus` 也是 compare-and-set。存的紀錄不是預期的那一筆時，回傳 `false`，什麼都不寫。
- session 跟 API token 只存 hash，token 本身不存。
- `report` 只留 Run 的第一份回報。第二份，或是 Run 結束之後才來的，丟 `InvalidInput`。
- `createAccount` 在 user id、username 或 external id 已經被用掉時丟 `InvalidInput`。`getRun` 跟 `updateAccount` 碰到不認得的 id 丟 `NotFound`。

`StorePort` 沒有 `close()`，連線可以一直開到 process 結束。

store plugin 可以用 `forms.store` 描述 Store 頁上的表單，欄位怎麼寫跟 tracker 的表單一樣。下面是 Postgres 的，有刪減：

```ts
forms: {
  store: {
    fields: [
      {
        key: 'url',
        label: 'Connection string',
        type: 'secret',
        required: true,
        placeholder: 'postgres://user:password@host:5432/souzu',
      },
      {
        key: 'schema',
        label: 'Schema',
        type: 'text',
        placeholder: 'souzu',
        description: 'Optional: souzu when left blank, made if missing.',
      },
    ],
  },
},
```

store plugin 也可以同時提供 tracker，`@souzu/sqlite` 跟 `@souzu/postgres` 就是這樣，使用者選一次就兩個都有了。tracker 如果借用 store 的資料庫，要把自己的表放在 store 的表旁邊、取一個自己的名字，並用 `ctx.board` 區分，兩個看板才不會共用同一批表。

契約測試看[跑契約測試](/zh/extend/contract-tests)。想看真的 store 怎麼寫，可以對照 `@souzu/sqlite`。

## Runner

runner plugin 替一次 Run 啟動 AI 的 CLI。Agents 頁上每個 agent，engine 都會呼叫一次你的工廠，agent 存檔時再呼叫一次。`options` 是那個 agent 的表單內容。

```ts
runner: (ctx, options) => ({
  start(spec) {
    // spawn the CLI, return a RunHandle
  },
}),
```

`start(spec)` 要馬上回傳一個 `RunHandle`：`exit` 是個 promise，CLI 結束時帶著 `{ code, signal }` 結案；另一個是 `terminate(signal)`。`spec` 裡有這些：

| 欄位              | 用途                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------- |
| `runId`、`target` | 這是哪一次 Run，做的是哪張 item 或 task。                                               |
| `workspace`       | 這張 item 的工作目錄，已經建好了。CLI 要以它當 cwd 執行。                               |
| `repos`           | Souzu 放 git clone 的地方，有放才會有。agent 會從那裡開 worktree，所以也要能寫入。      |
| `mcp`             | engine 給這次 Run 的 MCP 網址跟 token。token 只碰得到這次 Run 的 item，Run 結束就失效。 |
| `prompt`          | 規則的 prompt，變數已經填好。                                                           |
| `model`、`effort` | 規則設了的話，是規則的 model 跟 effort。有的話用它，不用 agent 自己 options 裡的。      |
| `resume`          | 這個 agent 在這張 item 上之前的 session，可以接回去。                                   |
| `logPath`         | agent 印出來的東西要寫到哪裡。資料夾已經存在。                                          |
| `onActivity()`    | agent 印出任何東西就呼叫一次，告訴 engine 這次 Run 沒有卡住。                           |
| `onSession(id)`   | 把這次 Run 最後用的 session 告訴 engine，之後的 Run 才接得回去。                        |
| `onSpawn(pid)`    | CLI 每次以自己的 process group 啟動時呼叫，`pid` 是 group 的領頭。                      |

agent 是用那個 MCP 網址跟 engine 溝通的。`@souzu/fake-runner` 是最小的真 runner，可以看到這件事怎麼做：它用 HTTP 連過去，帶著 `Authorization: Bearer <token>`，從那裡呼叫 engine 的工具。你包的 CLI 也要拿到這組網址跟 token。

契約對 runner 的要求有這些：

- CLI 要以自己的 process group 啟動，`terminate` 才碰得到它啟動的所有東西。engine 先送 `SIGTERM`，`hardGraceSeconds` 到了 Run 還沒結束，再送 `SIGKILL`。
- `resume` 指的 session CLI 找不到時，不要失敗，改開新的 session，並用 `onSession` 回報實際用的那個。
- `exit` 要以 CLI 的 `{ code, signal }` 結案。CLI 根本沒裝的話，回 `code: null`、`signal: null`，engine 會記成沒有啟動。
- CLI 拒絕了 agent 的某個動作時，在 exit 裡帶 `denials`；runner 自己把 agent 結束掉時，帶 `stoppedFor`。這兩個都是 `RunExit` 的欄位，用法可以看 `@souzu/claude-cli`。

選用的方法：

| 方法                           | 什麼時候要加                                                                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `doctor()`                     | Run 之前有東西要檢查：CLI 有沒有裝、agent 要的東西在不在。回傳的每一筆有 `level`、`message`，還可以有 `fix`，是讓人自己跑的指令。 |
| `plugins()`、`updatePlugins()` | runner 會從 git 抓東西，Agents 頁才能顯示每個目前在哪個版本，並重新抓。                                                           |
| `connections()`                | 你能回報每個 MCP server 在最近一次 `doctor` 時的狀況。                                                                            |
| `skills()`                     | agent 有規則的 prompt 叫得到的 skill，Workflow 頁可以幫忙補完。                                                                   |

`forms.runner` 描述 Agents 頁上的表單，欄位跟 tracker 的表單一樣。`@souzu/codex-cli` 的比較精簡。它用 `defaults` 給表單起始值，用 `showWhen` 讓 API key 只在登入方式是 API key 時才出現，另外還有 `permissions`、`boolean` 跟 `textarea` 欄位。下面只留登入方式的部分：

```ts
forms: {
  runner: {
    defaults: { permissions: 'allowlist', auth: 'inherit-login' },
    fields: [
      {
        key: 'auth',
        label: 'Sign-in',
        type: 'select',
        required: true,
        choices: [
          { value: 'inherit-login', label: "This machine's codex login" },
          { value: 'api-key', label: 'An OpenAI API key' },
        ],
      },
      {
        key: 'env.CODEX_API_KEY',
        label: 'API key',
        type: 'secret',
        showWhen: { key: 'auth', value: 'api-key' },
      },
    ],
  },
},
```

表單裡 key 叫 `model` 或 `effort` 的欄位，每條規則也可以自己設。Workflow 頁上選了這個 agent 的規則都會出現這兩欄，選項是欄位自己的 `choices`，或是 `choices(options)` 用規則的 model 查回來的。規則設的值會放在 `spec.model`、`spec.effort`。清單裡沒有的值也要收的話，欄位加上 `custom: true`。

runner 的表單還有兩個可以用的東西。`allow(call)` 決定人對 agent 問的某個動作按「一律允許」時，要怎麼寫進 options：它回傳要加進哪個 list 欄位、加什麼內容，像 Claude 的 `allowedTools` 加上 `Bash(git push)`。沒有它的話，動作只能允許一次。`expand(key, value, ctx)` 給「一列裝的是一整組東西」的 `list` 欄位用，像 Claude 的 marketplace。它回傳可以勾來換掉那一列的選項，普通的一列就回 `undefined`。

## Auth

auth plugin 只回答一個問題：這個人是誰？他能做什麼，是 Souzu 自己存在 store 裡的。

```ts
auth: (ctx, options) => ({
  async login({ username, password }) {
    // return { userId, displayName }, or undefined when the credentials are wrong
  },
}),
```

`login` 拿到登入頁輸入的帳號跟密碼，回傳 `Identity`，也就是 `{ userId, displayName }`；帳密不對就回 `undefined`，而且不要講是哪一個不對。你問的那個系統自己壞掉時，要丟 `Error`，不然服務掛了看起來會像密碼打錯。`@souzu/auth-http` 就是這樣做的：登入服務回 4xx 代表不行，除了 200 以外的其他狀況都當成錯誤。

這個工廠的 `ctx` 還多一個 `store`。`@souzu/auth-builtin` 用它來存帳號跟密碼 hash。

自己存密碼的 plugin 可以另外提供 `accounts`，裡面有 `create` 跟 `setPassword`。有的話，看板就會出現建帳號、設密碼的功能。只是去問別的系統的 plugin 就不用寫。

auth 沒有 `forms.auth`。它是寫在設定檔的 `auth` 區塊，旁邊還有 session 的有效時間：

```jsonc
"auth": {
  "plugin": "souzu-plugin-myauth",
  "options": { },
  "session": { "ttl": "7d" }
}
```

auth 目前還沒有契約測試，針對 `login` 自己寫測試。

## Source

source plugin 把別的地方的 issue 拉進來，像 GitHub、GitLab。卡片本身放在本地的 tracker。issue 開著的時候進來，Souzu 做完就離開，issue 跟卡片的對應記在 store。

```ts
source: (ctx, options) => ({
  async list() { /* every open issue */ },
  async get(key) { /* the issue and its comments, or undefined */ },
  async comment(key, body) {},
  async close(key) {},
  async reopen(key) {},
}),
```

每個 issue 是一個 `SourceIssue`：`key`、`name`、`url`、`title`、`body`、`closed`、`assignees`。

- `key` 在這個 source 可能指到的所有 repo 或 project 之間都不能重複，例如用 issue 的網頁網址。別的 repo 留下來的對應，不能對到這個 repo 的 issue。
- `name` 是人平常怎麼稱呼它，像 `#12`。
- `formerKeys` 列出同一個 issue 以前用過的 key，給 issue 網址改過格式的服務用。記在舊 key 底下的卡，仍然是這個 issue 的卡。
- `assignees` 是 `people()` 列出來的 id，有這個方法的話。

`list()` 回傳所有開著的 issue。它可以比寫入慢幾秒，所以呼叫的人看到它說有變動時，會再用 `get` 確認。`get(key)` 讀的是 issue 本身，不會落後，找不到時回 `undefined`：被刪了、搬走了，或是 token 看不到了。找到時連留言一起回傳，格式是 `{ issue, comments }`，每則留言有 `author`、`createdAt`、`body`。

有些成員是選用的：

- `assignee`：agent 要處理誰的 issue，沒設就是每個人的。
- `place`：issue 放在哪裡。同一個 repo 或 project 不管網址怎麼打，都要是同一段字，例如 `github.com/acme/web`。Souzu 會擋下第二個接同一處的版子。沒給的話，兩個版子接同一個 repo 時，每個 issue 都會一直多出新的卡。
- `people()`：issue 可以指派給誰，給看板的篩選跟指派選單用。
- `assign(key, assignees)`：把 issue 指派給這些 id，不多也不少，回傳對方實際收下的人。
- `retitle(key, title)`：卡片改名時跟著改 issue 的標題。
- `setDueDate(key, day)`：issue 有到期日時才寫，每個 issue 也要給 `dueDate`。

source 沒有自己的看板，所以表單是 `forms.source`，畫在 Tracker 頁選 tracker 的那個地方。`@souzu/github` 就是一個短的真例子：有必填的 `repo` 跟 `token`，還有一個由 `choices` 填選項、標了 `narrows` 的 `assignee`：

```ts
forms: {
  source: {
    fields: [
      { key: 'repo', label: 'Repo', type: 'text', required: true, placeholder: 'owner/name' },
      { key: 'token', label: 'Token', type: 'secret', required: true },
      {
        key: 'assignee',
        label: 'Assignee',
        type: 'select',
        narrows: true,
        placeholder: 'Everyone',
      },
    ],
    async choices(options) {
      // look up who can be assigned, return { assignee: [{ value, label }] }
    },
  },
},
```

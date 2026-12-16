# 認識 plugin

Souzu 跟外面的東西打交道，靠的都是 plugin：卡片放在哪、它自己的狀態存哪、用哪個 AI 做事。這篇講 plugin 是什麼、能做哪五種事，還有 engine 怎麼找到它、載入它。

## Plugin 就是 npm 套件

plugin 是一個普通的 npm 套件。engine 用 `import()` 載入，跟自己跑在同一個 process 裡，所以不用另外部署服務，也不用學什麼通訊協定。代價是沒有沙箱。plugin 的權限跟 engine 一樣大，只裝你信得過的。這部分在[安全](/zh/guide/advanced/security)有講。

內建的跟第三方的載入方式完全一樣。SQLite、Jira Cloud、Claude Code、Codex 本身也都是套件，它們用到的東西你也都拿得到。plugin 只能用 `@souzu/core` 公開的東西，不能 import server，也不能 import 別的 plugin。公開的內容有 `definePlugin`、plugin 要實作的型別（`TrackerPort`、`StorePort`、`RunnerPort`、`AuthPort`、`SourcePort`），還有 engine 認得的錯誤 class。

## 五種角色

| 角色      | 做什麼                                                                        | 例子                                                                                                      |
| --------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `tracker` | 存卡片，連同底下的 task、留言跟附件。                                         | `@souzu/sqlite`、`@souzu/jira-cloud`、`@souzu/postgres`、`@souzu/mysql`、`@souzu/mssql`、`@souzu/mongodb` |
| `store`   | 存 Souzu 自己的狀態：Run、暫停旗標、設定、帳號、session 跟 API token。        | `@souzu/sqlite`、`@souzu/postgres`、`@souzu/mysql`、`@souzu/mssql`、`@souzu/mongodb`                      |
| `runner`  | 替一次 Run 啟動 AI 的 CLI，被叫停時把它結束。                                 | `@souzu/claude-cli`、`@souzu/codex-cli`、`@souzu/fake-runner`                                             |
| `auth`    | 回答「是誰在登入」，不管他能做什麼。權限放在 store。                          | `@souzu/auth-builtin`、`@souzu/auth-http`                                                                 |
| `source`  | 從別的地方把 issue 拉進來，Souzu 做完再把它關掉。卡片還是放在本地的 tracker。 | `@souzu/github`、`@souzu/gitlab`                                                                          |

一個套件可以同時提供好幾種角色。`@souzu/sqlite` 既是 tracker 也是 store，`@souzu/postgres` 也是。從使用者的角度怎麼用，看 [Tracker](/zh/guide/trackers/database) 跟 [Store](/zh/guide/advanced/stores)。

## Plugin 匯出什麼

套件的 default export 是 `definePlugin` 的回傳值。每個角色是一個工廠函式，engine 呼叫它來建出實例。有提供的角色才寫那個 key：

```ts
import { definePlugin } from '@souzu/core'

export default definePlugin({
  name: 'souzu-plugin-memory',
  apiVersion: 1,
  tracker: (ctx, options) => {
    // return a TrackerPort
  },
})
```

`apiVersion` 要跟 engine 要求的版本一模一樣，目前是 `1`。不一樣的話 engine 不會載入。

每個工廠拿到兩個參數。`ctx` 是 engine 塞進來的：

- `clock`：取得現在時間的唯一管道，plugin 自己不要呼叫 `Date.now()`。
- `configDir`：設定檔所在的資料夾，`options` 裡的相對路徑從這裡算。
- `dataDir`：plugin 放檔案的絕對路徑。tracker 跟 source 拿到的是它服務的那個看板的資料夾。
- `board`：那個看板的 id，有的話才會帶。
- `statuses`：Souzu 的 status 名稱跟 tracker 自己的 key 之間的雙向對照。
- `gitAccess`：選填。網址落在某個設了 SSH key 的 repository 底下時，回傳那個網址跟帶著那把 key 的 `ssh` 指令。

`auth` 的 `ctx` 還多一個 `store`，因為 `@souzu/auth-builtin` 的帳號就存在那裡。

`options` 是設定給這個 plugin 的值，原封不動交過來。設定檔裡的 `${VAR}` 已經換成環境變數的值。tracker 跟 runner 的值是看板上存的，secret 已經解密。engine 不會驗它，所以要在工廠裡自己驗。有問題就丟 `Error`，訊息寫清楚是哪一欄，像是 `options.refPrefix must be ...`。engine 會在前面補上 plugin 的名字，然後拒絕啟動。

## 在哪裡指定 plugin

| 角色      | 在哪裡                                          |
| --------- | ----------------------------------------------- |
| `tracker` | Tracker 頁。選官方的，或選 **Another plugin**。 |
| `source`  | 一樣在 Tracker 頁，跟 tracker 選同一個地方。    |
| `store`   | Store 頁，或設定檔的 `store`。                  |
| `runner`  | Agents 頁。每個 agent 各自指定一個 plugin。     |
| `auth`    | 設定檔的 `auth`。                               |

不管在哪裡，填的都是套件名。在設定檔裡長這樣：

```jsonc
"auth": {
  "plugin": "@souzu/auth-http",
  "options": { "url": "https://sso.example.com/verify" }
}
```

**Another plugin** 可以填 npm 套件名，也可以填 build 好的 plugin 資料夾路徑。`~` 代表你的家目錄，相對路徑從設定檔所在的資料夾算，所以還沒發佈到 npm 也能先試。

engine 找套件的方式跟一般專案找自己的相依套件一樣：先從設定檔所在的資料夾找，找不到再從 engine 自己安裝的位置找。內建的 plugin 跟著 CLI 一起裝，所以不用設定就找得到。

要把 plugin 裝在設定檔旁邊，用：

```sh
souzu plugin add souzu-plugin-memory
```

這會在設定檔的資料夾跑 `npm install --save-exact`，那裡沒有 `package.json` 的話會先建一個。沒帶 `--config` 時，這個資料夾是 `SOUZU_DATA_DIR` 指的資料夾，沒設就是 `~/.souzu`。如果你的 instance 是用 `--config` 啟動的，裝的時候也帶一樣的參數，plugin 才會裝到那份設定檔旁邊：

```sh
souzu plugin add souzu-plugin-memory --config ./souzu.config.jsonc
```

官方 `@souzu/` 的 plugin 會自動裝成跟你現在這個 Souzu 同一個版本。

## Plugin 載入失敗

engine 會拒絕啟動，並告訴你是哪個 plugin、卡在哪一步：

| 步驟            | 常見原因                                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| `resolve`       | engine 會找的地方沒有裝這個套件。                                                                         |
| `import`        | 套件在，但載入時就丟錯，或是裝到的不是 build 過的 JavaScript。                                            |
| `check export`  | default export 不是 `definePlugin(...)` 的結果、`apiVersion` 跟 engine 不一樣，或是沒有提供設定要的角色。 |
| `create <role>` | 工廠丟錯了，多半是 `options` 沒通過它自己的檢查。                                                         |

engine 不會跳過壞掉的 plugin 繼續跑。少了 tracker、store 或 runner，它本來就沒有事可做，跳過只會讓人以為它在運作。

[`souzu doctor`](/zh/reference/doctor) 會載入 store、tracker、規則有用到的每個 agent 的 runner，還有 auth plugin，把失敗的一次全部列出來。新裝了 plugin 的話，`start` 之前先跑一次。

## 接下來

- [寫一個 tracker plugin](/zh/extend/tracker-plugin)：從頭到尾走一個完整的範例。
- [其他角色的 plugin](/zh/extend/other-roles)：store、runner、auth、source。
- [跑契約測試](/zh/extend/contract-tests)、[發佈 plugin](/zh/extend/publishing)：測試跟上架。

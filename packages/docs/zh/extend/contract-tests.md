# 契約測試

`@souzu/testkit` 帶了每個 plugin 都要過的測試。內建的跟第三方的跑的是同一套。這篇講怎麼把它們接進你的 plugin，還有這個 repo 怎麼在 workspace 外面驗範例。

## testkit 裡有什麼

| 角色      | 函式                                   | 你給的 setup 要回傳                                |
| --------- | -------------------------------------- | -------------------------------------------------- |
| `tracker` | `describeTrackerContract(name, setup)` | `{ tracker, tieRanks?, teardown? }`                |
| `store`   | `describeStoreContract(name, setup)`   | `{ store, teardown? }`，`setup` 會拿到一個 `Clock` |
| `runner`  | `describeRunnerContract(name, setup)`  | `{ runner(behavior), missing() }`                  |
| `source`  | `describeSourceContract(name, setup)`  | `{ source, open, closeElsewhere, teardown? }`      |

`auth` 沒有契約，`login` 自己寫測試。

把 testkit 跟 `vitest` 裝成 dev dependency。testkit 把 `vitest` 當 peer dependency，測試是用它的 `describe`、`it` 註冊的。

```sh
npm install --save-dev --save-exact @souzu/testkit vitest
```

`devDependencies` 裡也要放 `@souzu/core`，版本跟 testkit 依賴的是同一個確切版本。版本的事看[發佈 plugin](/zh/extend/publishing)。

## Tracker

tracker 的契約需要一個 `PluginContext`，它的 status 對照要認得這幾個 status：item 的 `refining`、`ready-to-split`、`in-progress`，還有 task 的 `to-do`、`in-progress`、`manual`。`@souzu/core` 有匯出用預設流程組出這份對照需要的東西。下面是範例完整的契約測試：

```ts
import {
  createStatusMap,
  DEFAULT_WORKFLOW,
  TASK_STATUS_DISPLAY,
  type PluginContext,
} from '@souzu/core'
import { describeTrackerContract } from '@souzu/testkit'
import { expect, it } from 'vitest'
import plugin from './index.js'

// The status keys the contract needs, mapped the way a config's `statuses` would.
const ctx: PluginContext = {
  clock: { now: () => new Date() },
  configDir: '',
  dataDir: '',
  statuses: createStatusMap({
    item: Object.fromEntries(DEFAULT_WORKFLOW.statuses.map((s) => [s.id, s.name])),
    task: TASK_STATUS_DISPLAY,
  }),
}

describeTrackerContract('memory', async () => ({ tracker: await plugin.tracker!(ctx, {}) }))

it('refuses a ref prefix that is not upper-case', () => {
  expect(() => plugin.tracker!(ctx, { refPrefix: 'mem' })).toThrow('options.refPrefix')
})
```

fixture 是呼叫你自己的工廠建出實例，所以契約走的路跟 engine 走的是同一條。你要是回傳 `teardown`，整組測完會執行它，連到真的服務的 tracker 可以在這裡清東西。自己存排序值的 tracker 還可以回傳 `tieRanks(first, second)`，把第二張卡的排序值改成跟第一張一樣。沒給的話，排序值相同的那條測試就不會檢查任何東西。

第二個測試是 plugin 自己的：`options` 的檢查不在契約裡面。

契約的行為有幾點要知道：

- 它只看自己建出來的東西，所以 tracker 裡本來就有別的資料也沒關係。
- `list` 可以比寫入慢幾秒，契約最多會等 10 秒。`get`、`children`、`dependencies` 要馬上讀得到寫入的結果，契約不會等它們。
- `assign` 加 `people`、`readHeartbeats` 加 `writeHeartbeat`，tracker 有才會測。沒有的 tracker 會跳過這兩條。
- 每條測試有 30 秒，因為遠端的 tracker 一條測試就要來回好幾次。

## Store

`setup` 在每條測試前都會呼叫，要回傳一個空的 store，而且它蓋的時間要從拿到的 `Clock` 來。測試 lease 跟時間戳時，契約會自己撥動那個時鐘。下面是 SQLite 的：

```ts
import { describeStoreContract } from '@souzu/testkit'

describeStoreContract('sqlite', async (clock) => {
  const db = openDatabase(':memory:')
  migrate(db, STORE_MIGRATIONS)
  return { store: createSqliteStore(db, clock) }
})
```

`openDatabase`、`migrate` 這些是 SQLite 自己的輔助函式。store 做完需要把建的東西丟掉的話，就回傳 `teardown`，Postgres 的 store 就是這樣把每條測試建的 schema 清掉。

## Runner

runner 的契約需要一個冒充 AI CLI 的替身，因為契約不能真的去跑 CLI。這個替身由你的 fixture 提供。契約會要一個 runner，它的 CLI 會做下面三件事之一：

| `behavior`   | 替身 CLI 做的事                                                                     |
| ------------ | ----------------------------------------------------------------------------------- |
| `succeed`    | 印出一個做完的 agent 會印的東西，然後 exit 0。                                      |
| `hang`       | 自己再啟動一個子 process，然後一直等到被結束。                                      |
| `no-session` | 不管要接哪個 session 都拒絕，像 CLI 碰到沒留過的 session 一樣，重新開始的話就成功。 |

`missing()` 回傳的是 CLI 沒裝的 runner。契約會檢查：

- 成功的 Run 以 CLI 的 exit code 結束，log 裡有東西，有回報 activity，也有回報 session。
- 要接的 session 不見了，runner 會開新的並回報新的那個。
- `terminate('SIGTERM')` 結束得掉卡住的 Run。
- CLI 不存在時以 `code: null` 結束，engine 會記成沒有啟動。

傳給 CLI 什麼（參數、prompt、MCP 網址）不在契約裡，要在你的 runner 旁邊自己測。`claude-cli` 跟 `codex-cli` 的 `src/index.test.ts` 兩邊都有，可以參考。

## Source

source 的契約需要一個 fixture，能像另一頭的人一樣動手。除了 `source` 本身，還要給契約兩個函式：

- `open(title, body, comments?)`：像人一樣開一張 issue，後面依序跟著留言，回傳它的 key。
- `closeElsewhere(key)`：在 Souzu 背後把一張 issue 關掉。

source 的 options 要收所有開著的 issue，所以不要設 `assignee`。那個地方本來就有別的 issue 也沒關係。`list` 的斷言最多等 20 秒讓清單追上，測完時整組會把自己開的 issue 關掉。

## 怎麼跑

就是一般的 `vitest` 測試，`vitest run` 就行了。範例的 `package.json` 寫的是：

```json
"scripts": {
  "typecheck": "tsc --noEmit",
  "test": "vitest run"
}
```

## 在 workspace 外面驗一次

你發佈的 plugin 是別人從 npm 裝的，不是在 workspace 裡。這個 repo 有一支 `scripts/verify-plugin-example.ts`，用同樣的方式驗範例：

1. 先 build 所有套件，再把 `@souzu/core` 跟 `@souzu/testkit` 打包成 tarball。
2. 把 `examples/tracker-memory` 複製到 workspace 外面的暫存資料夾。
3. 把複製出來的那份的 `@souzu/core`、`@souzu/testkit` 指到 tarball。另外替 `@souzu/core` 加一條 `overrides`，因為 testkit 是用版本號要 core，而那個版本還不在 registry 上。
4. 跑 `npm install`、`npm run typecheck`、`npm test`、`npm run build`。
5. import build 出來的 `dist/index.js`，確認它匯出的 plugin 名字是 `souzu-plugin-memory`、`apiVersion` 是 1、而且有 `tracker`。

在 repo 根目錄用 `pnpm verify:plugin-example` 跑。它要連網路裝 `vitest` 跟 `typescript`，所以 CI 不跑。改了 `@souzu/core` 的公開型別、testkit 的契約或是範例之後，記得跑一次。

自己的 plugin 不一定要用這支腳本。在乾淨的 checkout 裡重新 `npm install`，再跑 `npm test` 跟 `npm run build`，看到的東西是一樣的。記得確認 build 出來的 `dist/index.js` 單用 Node 就 import 得起來，因為 engine 就是這樣載入的。

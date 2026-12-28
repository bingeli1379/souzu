# Tracker plugin

這篇帶你照著 [`examples/tracker-memory`](https://github.com/bingeli1379/souzu/tree/main/examples/tracker-memory) 走一遍，那是一個把卡片放在記憶體裡的 tracker。你可以直接把那個資料夾複製過去當起點。還沒看過的話，先看 [Plugin 是什麼](/zh/extend/plugins)。

## 套件的樣子

範例一共六個檔案：

```
tracker-memory/
├── package.json
├── tsconfig.json
├── tsconfig.build.json
└── src/
    ├── index.ts          plugin 的匯出，跟 options 的檢查
    ├── tracker.ts        TrackerPort 本體
    └── tracker.test.ts   契約測試
```

大部分規矩都看得到在 `package.json` 裡：

```json
{
  "name": "souzu-plugin-memory",
  "type": "module",
  "files": ["dist"],
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc -p tsconfig.build.json",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "devDependencies": {
    "@souzu/core": "1.0.0-beta.7",
    "@souzu/testkit": "1.0.0-beta.7",
    "typescript": "7.0.2",
    "vitest": "5.1.0"
  },
  "peerDependencies": {
    "@souzu/core": "1.0.0-beta.7"
  }
}
```

套件是 ESM，engine 用 `import()` 載入，所以發佈出去的要是 Node 能直接跑的 JavaScript。範例用 `tsc` 編譯，`module` 設成 `NodeNext`，所以相對路徑的 import 要寫 `.js` 副檔名。用 bundler 打包也可以。

`@souzu/core` 放在 `peerDependencies`，`devDependencies` 另外放一份給自己 build 跟跑測試用。為什麼這樣放，在[發佈 plugin](/zh/extend/publishing)裡說明。版本跟範例一樣，寫確切的版本。

## 匯出

`src/index.ts` 很短：

```ts
import { definePlugin, type Plugin } from '@souzu/core'
import { createMemoryTracker } from './tracker.js'

const plugin: Plugin = definePlugin({
  name: 'souzu-plugin-memory',
  apiVersion: 1,
  tracker: (ctx, options) => {
    // The engine hands options over untouched: checking them is the plugin's job.
    const { refPrefix = 'MEM' } = (options ?? {}) as { refPrefix?: unknown }
    if (typeof refPrefix !== 'string' || !/^[A-Z][A-Z0-9]*$/.test(refPrefix))
      throw new Error('options.refPrefix must be upper-case letters and digits, e.g. "MEM"')
    return createMemoryTracker(ctx, refPrefix)
  },
})

export default plugin
```

工廠自己檢查 `options.refPrefix`，不對就丟錯。填錯的話，啟動時會看到 `plugin "souzu-plugin-memory": create tracker: options.refPrefix must be ...`。工廠也可以寫成 `async` 回傳 promise，要先開連線的話就會這樣寫。

## status 用的是邏輯名

tracker 永遠看不到 `Ready to Split` 這種顯示名。進出 port 的 status 一律是 Souzu 的邏輯名，像 `refining`、`to-do`。同一個 status 在各家 tracker 裡也有自己的 key：SQLite 用名字，Jira 用 id。流程設定負責把兩邊對起來，`ctx.statuses` 就是那份對照：

- `ctx.statuses.toTracker(kind, status)` 把邏輯名換成 tracker 自己的 key。要存東西之前先呼叫它。流程裡沒有那個 status 的對照時，它會丟錯。
- `ctx.statuses.fromTracker(kind, key)` 反過來換。沒有對到任何 status 的 key 會回 `undefined`。

`kind` 是 `'item'`（卡片）或 `'task'`（卡片底下的 task），兩邊的 status 是各自一組。

範例把 tracker 的 key 存在 `statusKey`，所有要回傳的 `WorkUnit` 都經過同一個函式組出來：

```ts
const view = (s: Stored): WorkUnit => ({
  ...s.unit,
  status: ctx.statuses.fromTracker(s.unit.kind, s.statusKey) ?? s.statusKey,
  labels: [...s.unit.labels],
})
```

key 對不到邏輯名的時候就直接回 key 本身，所以卡片停在 Souzu 不認得的 status 也還是看得到。

tracker 上每張卡有自己的頁面的話，把網址放在 `url`，卡片詳情就會多一顆按鈕，另開分頁打開它。卡片只存在 Souzu 裡就不用填。

時間也一樣，從 `ctx.clock.now()` 拿，不要自己呼叫 `Date.now()`。

## tracker 要做到的事

要實作的介面是 `TrackerPort`。每個呼叫各自生效，跨呼叫沒有 transaction。完整的註解在 `@souzu/core` 的型別裡，建議跟範例一起開著看。下面只講大概的樣子。

### 讀

| 方法                                                | 做什麼                                                                 |
| --------------------------------------------------- | ---------------------------------------------------------------------- |
| `list(kind, statuses)`                              | 一次回傳這個 kind、在這些 status 裡的所有單。item 照排序，新的排最後。 |
| `get(ref)`                                          | 回傳一張單現在的樣子。                                                 |
| `children(item)`                                    | 這張 item 的 task，舊的在前。                                          |
| `dependencies(item)`                                | 這張 item 的 task 之間誰要等誰。                                       |
| `comments(target)`                                  | 一張單的留言，舊的在前。                                               |
| `attachments(target)`、`readAttachment(target, id)` | 一張單的附件清單，跟其中一個附件的內容。                               |

`list` 可以比寫入慢幾秒。Jira 就是從搜尋索引讀的。剛寫完的人用的是寫入時回傳的結果，不會再 `list` 一次。`get`、`children`、`dependencies` 不能慢，engine 寫完馬上就會讀，所以要馬上看得到。

### 寫

| 方法                                                           | 做什麼                                                           |
| -------------------------------------------------------------- | ---------------------------------------------------------------- |
| `createItem({ title, body, status })`                          | 建一張卡片並回傳。                                               |
| `createTask(item, { title, body, status, origin, blockedBy })` | 在 item 底下建 task。`blockedBy` 是同一張 item 裡它要等的 task。 |
| `transition(ref, expectedFrom, to)`                            | 把單換到別的 status，但只有它還在 `expectedFrom` 時才換。        |
| `updateItem(ref, expectedVersion, patch)`                      | 改 `title` 或 `body`。`patch` 沒寫的欄位不會動。                 |
| `rank(ref, { before } 或 { after })`                           | 把 item 排到另一張的前面或後面。                                 |
| `addLabel`、`removeLabel`                                      | 加或拿掉一個 label，別人設的其他 label 不動。                    |
| `addComment`、`addAttachment`                                  | 在一張單上加留言或附件。                                         |
| `deleteComment`、`deleteAttachment`                            | 刪掉其中一個。                                                   |
| `deleteTask`、`deleteItem`                                     | 連同它的留言跟附件一起刪。刪 item 時，底下的 task 也一起刪。     |

其中有幾個是 compare-and-set，`@souzu/core` 的錯誤就是在這裡用的：

| 丟的錯           | 什麼時候                                                         |
| ---------------- | ---------------------------------------------------------------- |
| `NotFound`       | ref 不存在，或是它的 kind 不是這個方法要的。                     |
| `StatusConflict` | `transition` 發現單不在 `expectedFrom`。把單現在的樣子帶進去。   |
| `EditConflict`   | `updateItem` 帶來的 version 已經被別人換掉了。把現在的單帶進去。 |
| `InvalidInput`   | `createTask` 的 `blockedBy` 裡有一個不是這張 item 的 task。      |

`NotFound` 有第二個參數。tracker 上有這張單、只是它不是 Souzu 的（別的 project、Souzu 不收的類型）時，丟 `new NotFound(message, { foreign: true })`。這樣 engine 不會把它當成已經刪掉，會留著它的工作目錄，因為類型改錯了還可能改回來。

範例的 `transition` 就是 compare-and-set 的寫法：

```ts
async transition(ref, expectedFrom, to) {
  const s = find(ref)
  if (view(s).status !== expectedFrom) throw new StatusConflict(expectedFrom, view(s))
  s.statusKey = ctx.statuses.toTracker(s.unit.kind, to)
  s.unit.version = String(nextVersion++)
  return view(s)
},
```

每個 `WorkUnit` 都有一個 `version`，是不透明的字串。title、body、status 改了它就要變，留言、附件、label 改了它不用變。`updateItem` 拿它來比對，範例就是一個一直往上加的數字。

ref 對 Souzu 來說也是不透明的，而且單刪掉之後，它的 ref 不能再發給別張。範例的 ref 是 `MEM-1`、`MEM-2` 這樣，數字來自一個只會往上加的計數器。

### 選用的方法

tracker 用不到的就不用寫：

| 方法                                     | 什麼時候要加                                                                                                                                                                                                                                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `listStatuses(kind)`                     | tracker 的 status 是固定的一份清單。沒有的話什麼 key 都收，SQLite 就是這樣。接上 tracker 時會用 `name` 跟 `aliases` 對流程的 status。有些種類的 item 進不了某個 status 的話，把種類的名字寫在 `missingOn`，item 自己的 `lacks` 列出它到不了的流程 status，規則用得到的 agent 就會跳過那張。 |
| `listUnkeyed()`                          | status 清單固定，而且列得出卡在「流程裡沒有任何一站對應」的 status 的 item。                                                                                                                                                                                                                |
| `pushStatuses(stations, preview)`        | Souzu 可以替你補建缺的 status、把看板的欄排好。                                                                                                                                                                                                                                             |
| `lastStatusChange(ref)`                  | 單有 `updatedAt`，engine 才認得出人把卡片拖走又拖回來。                                                                                                                                                                                                                                     |
| `inScope(item)`                          | `list` 只看得到 `get` 能拿到的一部分。例如 Jira 只列進行中的 sprint。                                                                                                                                                                                                                       |
| `doctor(transitions)`                    | 只有 plugin 查得到的問題，像是 tracker 自己的 workflow 允不允許規則要做的轉移。回傳的每一筆有 `level`、`message`，還可以有 `fix`。                                                                                                                                                          |
| `assignee`、`assign`、`people`           | tracker 有指派人。沒有 `assign` 的話，Souzu 會讓人把卡片指派給它自己的帳號，紀錄由它來存。                                                                                                                                                                                                  |
| `setDueDate(ref, day)`                   | tracker 有到期日，item 也要給 `dueDate`。沒有的話由 Souzu 自己存。                                                                                                                                                                                                                          |
| `setEstimate(ref, points)`               | tracker 有估點，item 也要給 `estimate`，是點數。沒有的話由 Souzu 自己存。                                                                                                                                                                                                                   |
| `estimates()`                            | 你的 tracker 要在看板上打開才能估點時才寫，回傳現在有沒有打開。                                                                                                                                                                                                                             |
| `keepsSections`                          | tracker 在內文以外還有文字欄位時設成 `true`。放進 item 的 `sections`，每段都要有 `id`，空的也要給；`updateItem` 收到的 `sections` 要寫回去，`version` 也要把它們算進去。沒有的話，驗收條件由 Souzu 自己存。                                                                                 |
| `takesRefs`                              | 新的 item 或 task 可以自己帶 `ref` 進來時設成 `true`，這樣才能從 Jira 的匯出檔匯入卡片。                                                                                                                                                                                                    |
| `epics`、`setEpic`                       | tracker 能把 item 歸在 epic 之類的東西底下。                                                                                                                                                                                                                                                |
| `createEpic`、`renameEpic`、`deleteEpic` | Souzu 可以在 tracker 上新增 epic。三個要一起寫，不然都不寫。                                                                                                                                                                                                                                |
| `itemsUnder(epics, statuses)`            | tracker 有 epic，而且列得出一個 epic 底下所有的 item，包含已經結束的 sprint 裡的。沒有的話，roadmap 上的完成數會少算那些。                                                                                                                                                                  |
| `readHeartbeats`、`writeHeartbeat`       | 不只一個 process 打得開同一個 project，才需要用來擋第二個 engine。SQLite 同時只能一個，所以沒有。                                                                                                                                                                                           |

範例一個都沒實作，所以它就是 tracker 最少要做的那些。

## 描述看板上的表單

Tracker 頁會替你的 plugin 畫一張填 `options` 的表單，表單長什麼樣由 `forms.tracker` 描述。範例沒有附表單，加的話會像下面這樣，跟 SQLite plugin 的一樣：

```ts
export default definePlugin({
  name: 'souzu-plugin-memory',
  apiVersion: 1,
  tracker: (ctx, options) => {
    /* as above */
  },
  forms: {
    tracker: {
      fields: [
        {
          key: 'refPrefix',
          label: 'Ref prefix',
          type: 'text',
          placeholder: 'MEM',
          description: 'Items are numbered after it: MEM-1, MEM-2…',
        },
      ],
    },
  },
})
```

沒有 `forms.tracker` 的話，頁面上沒有欄位可填，plugin 就用空的 options 在跑。

`fields` 裡每一欄有這些屬性：

| 屬性          | 意思                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------- |
| `key`         | 值放在 `options` 的哪裡，用點路徑寫。`issueTypes.item` 會變成 `options.issueTypes.item`。 |
| `label`       | 欄位旁邊的文字。                                                                          |
| `type`        | 下面那幾種類型之一。                                                                      |
| `required`    | 沒填就不能存檔。                                                                          |
| `description` | 欄位底下的一行說明。                                                                      |
| `placeholder` | 空欄位裡的提示字。`select` 的話它也是清除選項上的字，見下面的 `narrows`。                 |

類型有這幾種：

| `type`     | 頁面上畫什麼，plugin 拿到什麼                                                                            |
| ---------- | -------------------------------------------------------------------------------------------------------- |
| `text`     | 一行輸入框。拿到字串。                                                                                   |
| `textarea` | 多行輸入框。拿到字串。                                                                                   |
| `secret`   | 遮起來的輸入框。engine 會加密存放、之後不再顯示，plugin 拿到的是明文。之後再存檔時留空，就沿用原本那個。 |
| `secrets`  | 一組有名字的 secret，名字由人取，每個名字對一個值，一列一組。                                            |
| `select`   | 下拉選單。拿到字串，加了 `multiple` 就是陣列。                                                           |
| `list`     | 字串陣列，頁面上一行一個。                                                                               |
| `json`     | 任意 JSON。離開欄位時，頁面會檢查格式並排版。                                                            |
| `boolean`  | 勾選框。勾了是 `true`，沒勾就不放進 `options`。                                                          |

### select 跟查詢

`select` 的選項有兩種來源。事先就知道的，直接寫在欄位上：

```ts
{
  key: 'mode',
  label: 'Mode',
  type: 'select',
  required: true,
  choices: [
    { value: 'fast', label: 'Fast' },
    { value: 'safe', label: 'Safe' },
  ],
}
```

選項要看人填了什麼才查得到的，像 Jira 的 issue type 要先有網址、token 跟 project，就不要在欄位上寫 `choices`，改在表單上放一個 `choices(options)` 函式。它拿到填到一半的 options，回傳以欄位 `key` 當 key 的選項：

```ts
forms: {
  tracker: {
    fields: [ /* ... */ ],
    async choices(options) {
      const found = await listPeople(options)
      return { assignee: found.map((p) => ({ value: p.id, label: p.name })) }
    },
  },
},
```

這裡的 `listPeople` 代表你的 tracker 要打的那個查詢。GitHub plugin 的 `assignee` 選單就是這樣填的。查不到的時候丟 `Error`，訊息會直接顯示給填表的人看。

頁面會自己查：這個查詢要讀的必填欄位都填好之後，人離開其中一格，就會查一次。查回來是空的 select 會顯示 **None found**。必填的 select 查完還是空的，頁面會先選第一個選項，人還能改。必填的 select 只有一個選項時，就直接填好、不顯示，因為沒有東西好問。存檔的時候，engine 會再呼叫一次 `choices`，確認存的值還查得到。

### 其他欄位選項

| 屬性       | 做什麼                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `multiple` | 用在 `select`：可以選好幾個，存成陣列。必填的在查回來之後會全部勾起來，人再自己取消。                                                      |
| `showWhen` | `{ key, value }`：另一欄是這個值時才顯示、才算必填。藏起來的欄位，已存的值會留著。                                                         |
| `custom`   | 用在 `select`：多一個 **Custom…** 選項，選了會出現一個框，可以打清單裡沒有的值，像比清單新的 model。                                       |
| `add`      | 用在 `list`，或是名字對設定的 `json` 物件：一列放一個，`add` 是新增按鈕上的字，像 `Add plugin`。                                           |
| `narrows`  | 這一欄只是縮小 engine 接哪些 item，像 Jira 的 `assignee`。改它不用先清空看板。選填的 `select` 也會多一個清除選項，字是它的 `placeholder`。 |
| `scopes`   | 這一欄決定 tracker 上哪些 item 會在看板上，像 Jira 的 issue type。看板上有 item 也能改，只要它們都還留在看板上。                           |

選填的 select 只在「空著本身有意思」的時候用。`assignee` 空著是每個人的卡。如果空著其實就是某一個選項，就改成必填，並把那個選項放進 `defaults`。

`defaults` 是整張表單的屬性，是新開一張表單時的起始值：

```ts
forms: {
  tracker: {
    defaults: { refPrefix: 'MEM' },
    fields: [ /* ... */ ],
  },
},
```

## 接上 engine

先把 plugin build 出來，再讓 engine 載得到它。開發的時候完全不用經過 npm：在 Tracker 頁選 **Another plugin**，填 plugin 資料夾的路徑，也就是有 `package.json` 跟 `dist/` 的那一層。

要用套件名安裝，不管是從 npm 還是本機資料夾，都用：

```sh
souzu plugin add souzu-plugin-memory
```

然後在 Tracker 頁選 **Another plugin**，填套件名，再填跳出來的表單。存檔的時候，engine 會用新的 options 呼叫一次你的工廠，工廠丟錯的話，存檔會被拒絕，顯示的就是你寫的訊息。另外有 Run 在跑、舊的 tracker 看板上還有卡片，或是別的 engine 已經在處理新的 tracker 時，也都會被拒絕。所以要在空的看板上換。

接著跑：

```sh
souzu doctor
```

套件找不到、export 形狀不對、`apiVersion` 不同、工廠丟錯，全都會在這裡列出來。在走到這一步之前先檢查什麼，看[跑契約測試](/zh/extend/contract-tests)。

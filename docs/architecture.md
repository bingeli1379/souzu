# Architecture

## 目標

- 一個後端 engine 定時檢查 tracker，命中規則就派 agent 做事，結果寫回。
- tracker 可抽換：沒有 Jira 也能用 sqlite 在本機跑。選哪個就只看哪個，不同步。
- 使用者不用寫 API：啟動設定在一份 config 檔，tracker、規則、status 對照、agent 在看板上設定、存在 store（config-and-rules.md）。
- 前端只是 API 的一個 client，用來看進度與操作，接哪種 tracker 都一樣。

不做的事見 plan.md 的 non-goals。

## 分層

Clean Architecture / ports and adapters。Domain 不認識 Jira、sqlite、claude。

```mermaid
flowchart LR
  FE["Frontend (Vue SPA)"] --> REST
  AG["Agent CLI"] --> MCP
  UA["User AI client (Claude Code, Codex)"] --> UMCP

  subgraph Driving["Driving adapters"]
    REST["REST API"]
    MCP["MCP facade (http)"]
    UMCP["User MCP (/mcp)"]
    POLL["Poller"]
  end

  subgraph App["Application"]
    UC["Use cases"]
    DOM["Domain: state machine, rules, outcome validation"]
  end

  subgraph Driven["Driven adapters"]
    ST["TrackerPort: sqlite, postgres, mysql, mssql, mongodb or jira-cloud"]
    RT["StorePort: sqlite, postgres, mysql, mssql or mongodb"]
    RUN["RunnerPort: claude-cli, codex-cli"]
    AUTH["AuthPort: auth-builtin, auth-http"]
    CLK["Clock"]
  end

  REST --> UC
  MCP --> UC
  UMCP --> UC
  POLL --> UC
  UC --> DOM
  UC --> ST
  UC --> RT
  UC --> RUN
  UC --> AUTH
  UC --> CLK
  RUN -. spawns .-> AG
```

要點：

- 狀態轉移、權限、驗證只寫在 use case 與 domain 一處，REST、MCP、Poller 進來都過同一關。
- MCP 有兩個入口：MCP facade 給 engine 派出的 agent，帶 run token，只能碰被派的那張 item；使用者 MCP（`/mcp`）給使用者自己的 AI client，身分是使用者，能做的事跟看板一樣（D57）。使用者 MCP 一個網址服務一個版子（`/mcp?board=<id>`，沒帶是這個人看得到的第一個），`list_boards` 列出看得到的版子（D155）。
- 一個 engine 帶好幾個版子（D155）。每個版子一套：store 的切片（`scopedStore`：ref 加上 `<版子 id>/` 前綴、`flow`、`tracker`、`board` 文件存成 `<文件>@<版子 id>`；帳號、session、token、暫停旗標、實例設定整台共用）、流程、tracker、engine 迴圈、心跳（engineId 後面加 `#<版子 id>`）。poll 是一個計時器，每輪依序跑每個版子，兩個版子不會搶同一個空位；limits 是整台的，每個版子認領時扣掉其他版子正在跑的 Run。REST 屬於版子的路由在 `/api/boards/:board/` 底下，server 用 AsyncLocalStorage 記住這個請求是哪個版子。
- port 的介面定義在 application 層，adapter 去實作它。
- 真正需要寫成程式介面的是 Tracker、Store、Runner、Auth、Source，它們也是 plugin 的五個角色（D44、D88、D154）。stage 是 config，model 是 agent 的參數，前端是 API 的 client。
- 所有用到現在時間的地方都從 `Clock` 拿，不直接呼叫 `Date.now()`。

## Ports

草稿，簽名之後以程式碼為準。下面列的是主要的方法與它們的約定，不是完整清單：完整的方法在 `packages/core/src/application/ports/` 的介面裡，沒列在這裡不代表沒有（2026-12-25 巡檢時，這裡還列著兩個早就不存在的方法，已拿掉）。adapter 的建構子注入 `Clock`，`createdAt`、`finishedAt`、`cancelRequestedAt` 這類時間由 adapter 蓋章，use case 只傳業務欄位。

TrackerPort 的每個方法各自生效，兩次呼叫之間沒有 transaction。Jira 做不到跨呼叫的原子性，所以 sqlite adapter 也不提供，use case 不能假設一連串寫入「全成功或全失敗」，中途失敗後重跑要能接著做（D47）。

`list` 可能比寫入晚幾秒才反映出來。Jira 的 `list` 走搜尋索引，實測建完 338ms 搜不到、1740ms 搜得到；`get` 與寫入本身是即時的。剛寫完的呼叫端要用寫入回傳的結果，不要馬上重新 `list`。Poller 下一輪自然會讀到，認領用的 compare-and-set 直接讀那張 issue，不受影響（D54）。

幾站共用一個 tracker status 時（D104），core 在 tracker plugin 外面包一層：讀回來的第一站換成 store 記的站，同一組裡的移動只寫 store。engine、REST、使用者 MCP 拿到的都是包過的那個，tracker plugin 看不到這件事。外面再包一層排序（D115）：item 換站成功後，排到新站最後一張的後面。

tracker 上有 status 沒對到任何一站的 item 時（D134），最裡面再包一層（`withUnkeyedItems`）：把它們讀成流程 `roles.unmapped` 那站（沒設是 `entry`），從那站移走時照 item 真正的 status 去轉。

Tracker 頁選的是 source（GitHub、GitLab Issues，D154）時，最裡面那層不是 source 的 plugin，是 store 那個 plugin 的 tracker 角色，options 全部留空（store 的 plugin 沒有 tracker 時用內建的 sqlite）。core 先包一層 `withSourcedItems`：`get` 一張拉進來的 item 時現場讀它的 issue，issue 內文與每則留言各變成一段 `sections`，`url` 是 issue 的網址（D194）；`list` 不讀 source，只從 store 的同步紀錄套上 issue 的指派人（本地的 tracker 沒有人可以指派），engine 照 source 的 `assignee` 認領，看板照它篩人（D158）。在卡片上改指派、標題、到期日會先寫到 issue，issue 上改的由每輪的同步帶回來（D233）。上面那幾層照舊包在外面。每輪 poll 開頭（狀態都對上之後、復原之前）engine 跑一次 `syncSource`，走最外層包好的 tracker：拉進新的 open issue、抄下每張的指派人、進 `done` 的關 issue（只留人移進 `done` 時選的那段字，沒選就不留，D158）、issue 那邊關或重開時移卡。source 的 `list` 跟 Jira 一樣會落後寫入幾秒（GitHub 實測新 issue 約 5 秒才列出、關掉的約 3 秒才消失），所以 `list` 暗示的變化都先用 `get` 讀過 issue 本身才動。

版子開了 sprint 時（D201），範圍由 sprint 決定。沒有 sprint 在跑時 `list` 是空的，engine 不動；只有看板的 `listBoard` 改讀下一個 sprint 的 `sprintItems` 給人看（D234）。Jira 的 tracker 自己做：`list` 只撈進行中的 sprint（D140），sprint 方法打 agile API。本地的 tracker 沒有 sprint，core 一律在最裡面那層外面包 `withLocalSprints`（不跑 sprint 時看板是一個看不見的 `board` sprint，D202）：sprint 與「哪張卡在哪個 sprint」讀寫 store，`list` 濾掉不在進行中 sprint 裡的 item（task 跟著 item），`inScope` 照同一份回答；沒有 sprint 在跑時 `list` 是空的。GitHub、GitLab 的版子卡片也放在本地的 tracker，一樣包（D204）；source 的同步拿的是同樣幾層、但沒包 `withLocalSprints` 的那條，backlog 的卡也對得到 issue，新拉進來的卡不會上看板。use case（`listSprints`、`createSprint`、`startSprint`、`completeSprint`、`moveToSprint`）只看 port，兩種一樣走。封存（D203）由 core 的 `withArchive` 包在每個版子 tracker 的最裡面幾層：store 記封存了哪些，tracker 自己會封存的（Jira）交給它，不會的由這層從 `list`、`plan`、`sprintItems` 濾掉。要問「還有沒有卡」的檢查（改流程、換 tracker、匯入設定）用 `LiveTracker.every`，少了 `withLocalSprints` 與 `withArchive` 這兩層過濾（D241）。

epic 也一樣（D207）：tracker 沒有 `epics` 的（本地、GitHub、GitLab），core 在最裡面那層外面、`withLocalSprints` 裡面包 `withLocalEpics`。epic 與「哪張卡在哪個 epic」讀寫 store，回傳 item 的每個方法都把 `epic` 套上去，所以 `plan`、`sprintItems` 跟著有；`createEpic`、`renameEpic`、`deleteEpic` 也是這層的。source 的 issue 會巢狀的（GitHub 的 sub-issue，source 有 `setParent`），每個 epic 也是一張 issue：這層先寫 source（開 issue、改標題、關掉、掛 parent）再寫 store，寫失敗 souzu 不動；`syncSource` 把底下有 sub-issue 的 open issue 當 epic 收下、不拉成卡片，並讓 item 跟著它的 issue 在哪個 parent 底下。`list` 暗示的變化一樣先用 `get` 讀過才動，剛在 souzu 改的名字、刪的 epic、換的 parent 不會被落後的清單蓋回去。GitLab 的 epic 要付費版，source 不實作那三個方法，epic 只存 store。

指派人也一樣（D218）：tracker 沒有 `assign`、版子也不是接 source 的，core 在 `withLocalEpics` 裡面包 `withLocalAssignees`。可以指派的人是看得到這個版子、沒停用的 souzu 帳號，指派給誰讀寫 store，回傳 item 的每個方法都套上 `assignee` 與 `assigneeName`。這層不設 tracker 的 `assignee`，所以只標記誰負責，engine 照樣接每個人的卡。

最外面一層是 `withStatusHistory`（D219）：item 建立、換站成功後，把進到哪一站、什麼時候記進 store 的 `status_change`。記的是看板上的站，不是 tracker 的 status，所以要包在 `withSharedStatuses` 外面。不經過 souzu 的移動（人直接在 Jira 拖）由 engine 每輪最後的 `observeStatuses` 補：列一次 item，跟最後一筆對不上的才 `get` 確認再寫，一輪最多 20 張。時間用 tracker 的 `lastStatusChange`，tracker 不知道就用發現的時間。

tracker 設了 assignee 時（D133），engine 認領與接回 item 用的是再包一層的 tracker（`assignedOnly`），每次 `list` 都照當下的 assignee 濾掉不是那個人的 item，task 不濾；看板、REST、使用者 MCP 拿到的是沒濾的那個，自己決定列哪些。

```ts
interface TrackerPort {
  list(kind: Kind, statuses: readonly string[]): Promise<WorkUnit[]>  // one query for all of them; items in rank order (D115)
  get(ref: Ref): Promise<WorkUnit>            // throws NotFound; foreign when the tracker has it but it is not souzu's (D153)
  inScope?(item: Ref): Promise<boolean>       // optional: still among what list shows, e.g. Jira's sprint under way (D153)
  children(item: Ref): Promise<WorkUnit[]>
  dependencies(item: Ref): Promise<Dependency[]>
  comments(target: Ref): Promise<Comment[]>
  createItem(i: NewItem): Promise<WorkUnit>
  // compare-and-set: throws StatusConflict (with the unit as it is now) if current status != expectedFrom
  transition(ref: Ref, expectedFrom: string, to: string): Promise<WorkUnit>
  rank(ref: Ref, place: { before: Ref } | { after: Ref }): Promise<void>  // the item's place in the order, version untouched (D115)
  addComment(c: NewComment): Promise<Comment>
  deleteComment(target: Ref, id: string): Promise<void>
  // compare-and-set on version: throws EditConflict (with the unit as it is now)
  updateItem(ref: Ref, expectedVersion: string, patch: ItemPatch): Promise<WorkUnit>
  attachments(target: Ref): Promise<Attachment[]>
  addAttachment(target: Ref, a: NewAttachment): Promise<Attachment>
  readAttachment(target: Ref, id: string): Promise<{ attachment: Attachment; data: Uint8Array }>
  deleteAttachment(target: Ref, id: string): Promise<void>
  // children and dependencies see a task the moment it exists, unlike list: verdicts are checked against them
  createTask(item: Ref, t: NewTask): Promise<WorkUnit>   // throws InvalidInput when blockedBy is not a task of item
  deleteTask(ref: Ref): Promise<void>         // with its dependencies either way and comments; the ref is never reused (D70)
  deleteItem(ref: Ref): Promise<void>         // with all its tasks, comments and attachments (D74)
  addLabel(ref: Ref, label: string): Promise<WorkUnit>     // one label only, leaves the version alone (hold, D72)
  removeLabel(ref: Ref, label: string): Promise<WorkUnit>
  // Optional: the statuses a unit of this kind can be in, for a tracker with a fixed set (Jira).
  // The settings page picks keys from it, and a save is refused on a key outside it (D91).
  listStatuses?(kind: Kind): Promise<{ key: string; name: string; column?: string }[]>  // column: the board column it sits in (D139)
  lastStatusChange?(ref: Ref): Promise<string | undefined>  // on the tracker's clock, as WorkUnit.updatedAt (D140)
  // D201. Optional: a tracker that runs sprints itself (Jira); a local one gets them from core (withLocalSprints).
  sprints?(): Promise<Sprint[] | undefined>    // not closed, in board order; undefined when the board runs none
  enableBacklog?(): Promise<void>              // turns the tracker's own backlog on, items left on the board (D214)
  plan?(done: string | undefined): Promise<SprintGroup[]>  // every item by sprint not closed, the backlog last without done
  createSprint?(s: SprintPatch): Promise<Sprint>   // lands in future
  updateSprint?(id: string, patch: SprintPatch): Promise<Sprint>   // name, goal, dates; NotFound when closed
  startSprint?(id: string): Promise<Sprint>     // future -> active; needs both dates
  completeSprint?(id: string): Promise<void>    // active -> closed; the caller moves the unfinished items out first
  moveToSprint?(refs: readonly Ref[], sprint: string | undefined): Promise<void>  // undefined is the backlog; Jira takes 50 a call
  // D221. Optional: every item under these epics, whatever sprint it is or was in.
  itemsUnder?(epics: readonly Ref[], statuses: readonly string[]): Promise<WorkUnit[]>
  // D207. Optional: epics souzu keeps (withLocalEpics); Jira's are made in Jira.
  createEpic?(title: string): Promise<Epic>
  renameEpic?(ref: Ref, title: string): Promise<Epic>
  deleteEpic?(ref: Ref): Promise<void>     // its items are left under none
  // D211. Optional: a tracker whose epics carry a plan (Jira): epics() fills Epic.plan
  // (Start date, Due date, labels, components) and this writes it back.
  planEpic?(ref: Ref, change: EpicPlanChange): Promise<void>  // labels and components added and taken off one by one
  components?(): Promise<string[]>
  createComponent?(name: string): Promise<void>
  renameComponent?(name: string, to: string): Promise<void>
  deleteComponent?(name: string): Promise<void>
  roadmapDoctor?(components: boolean): Promise<DoctorFinding[]>  // fields off the epic's screen; Administer projects for components
}

interface Clock {
  now(): Date
}

// A plugin role like the tracker (D88); every store passes testkit's store contract.
// The comments are what later slices add.
interface StorePort {
  createRun(r: NewRun): Promise<Run>          // throws RunConflict if target already has a live Run; the store assigns the id
  getRun(id: string): Promise<Run>
  renewLease(id: string, leaseSeconds: number): Promise<void>
  touch(id: string): Promise<void>            // lastActivityAt = now (D34)
  recordSession(id: string, sessionId: string): Promise<void>
  report(id: string, verdict: Verdict, summary: string): Promise<void>   // first report only
  bumpProduced(id: string, key: 'questions' | 'tasks'): Promise<void>
  finishRun(id: string, outcome: Outcome): Promise<void>                  // + usage
  liveRuns(): Promise<Run[]>
  runsFor(target: Ref): Promise<Run[]>        // newest first
  latestRunsEndedIn(outcome: Outcome): Promise<Run[]>   // newest Run per target, if it ended so (auto-resume, D71)
  requestCancel(id: string, mode: CancelMode, by: CancelReason): Promise<void>  // first time stays; a hard one upgrades soft and its reason wins (D73)
  isPaused(): Promise<boolean>                // the global pause, kept in engine_state (D73)
  setPaused(paused: boolean): Promise<void>
  // The settings documents ('flow' D91, 'instance' and 'tracker' D105, 'agents' D107, 'repos' D120) as opaque JSON, each save a new
  // version of that document; the engine checks them.
  latestSettings(doc: SettingsDoc): Promise<SettingsVersion | undefined>   // undefined before the first save
  saveSettings(doc: SettingsDoc, expected: number | undefined, value: unknown, savedBy: string): Promise<SettingsVersion>  // throws SettingsConflict if not the latest
  settingsHistory(doc: SettingsDoc): Promise<SettingsVersion[]>             // every save, newest first (W4b)
  // Which status an item or task is in when several share its tracker status (D104, D139); no entry
  // is the first. from is set only while the engine moves it to another group.
  unitStatuses(refs: readonly Ref[]): Promise<Record<Ref, { status: string; from?: string; at?: string }>>
  setUnitStatus(ref: Ref, expected: UnitStation | undefined, next: UnitStation | undefined): Promise<boolean>  // compare-and-set on the whole entry; undefined clears
  // D201: a local tracker's sprints, in the order first saved, and which sprint each item is in; no entry is the backlog.
  sprints(): Promise<Sprint[]>
  saveSprint(s: Sprint): Promise<void>        // replaces the one with its id
  itemSprints(refs: readonly Ref[]): Promise<Record<Ref, string>>
  setItemSprint(refs: readonly Ref[], sprint: string | undefined): Promise<void>
  // D207: a local tracker's epics, in the order first made, each with its issue where issues nest; and which epic each item is under.
  epics(): Promise<KeptEpic[]>
  saveEpic(e: KeptEpic): Promise<void>        // replaces the one with its ref
  deleteEpic(ref: Ref): Promise<void>          // takes every item out of it too
  itemEpics(refs: readonly Ref[]): Promise<Record<Ref, Ref>>
  setItemEpic(refs: readonly Ref[], epic: Ref | undefined): Promise<void>
  // D218: the account each item is assigned to, on a tracker without assignees.
  itemAssignees(refs: readonly Ref[]): Promise<Record<Ref, string>>
  setItemAssignee(ref: Ref, userId: string | undefined): Promise<void>
  // D228: the day each item is due, on a tracker without due dates.
  itemDueDates(refs: readonly Ref[]): Promise<Record<Ref, string>>
  setItemDueDate(ref: Ref, day: string | undefined): Promise<void>
  // D236: points, on a tracker without estimates of its own.
  itemEstimates(refs: readonly Ref[]): Promise<Record<Ref, number>>
  setItemEstimate(ref: Ref, points: number | undefined): Promise<void>
  // D235: every move of an item between sprints; setItemSprint writes them.
  everySprintMove(): Promise<Record<Ref, SprintMove[]>>
  // D232: acceptance criteria, on a tracker without text fields of its own.
  itemCriteria(refs: readonly Ref[]): Promise<Record<Ref, string>>
  setItemCriteria(ref: Ref, text: string | undefined): Promise<void>
  // D231: every Run started from then on, and every item's statuses, for the statistics.
  runsSince(at: string): Promise<Run[]>
  everyStatusHistory(): Promise<Record<Ref, StatusChange[]>>
  // D219: the statuses each item entered, in the order written.
  statusHistory(refs: readonly Ref[]): Promise<Record<Ref, StatusChange[]>>
  addStatusChange(ref: Ref, change: StatusChange): Promise<void>
  setStatusHistory(ref: Ref, changes: readonly StatusChange[]): Promise<void>
  // D208: the roadmap's phases, oldest first, and where each epic sits; keyed by epic ref.
  roadmapPhases(): Promise<Phase[]>
  savePhase(p: Phase): Promise<void>
  deletePhase(id: string): Promise<void>
  epicPlacements(): Promise<EpicPlacement[]>
  savePlacement(p: EpicPlacement): Promise<void>
  forgetEpic(epic: Ref): Promise<void>         // its placement and every phase of it
}

interface RunnerPort {
  start(spec: RunSpec): RunHandle    // spawn headless CLI, returns handle
  doctor?(): Promise<DoctorFinding[]>   // the agent preflight
  plugins?(): FetchedPlugin[]        // plugins fetched from a git repository and the commit each is on (D118)
  updatePlugins?(source?: string): Promise<FetchedPlugin[]>   // fetch one, or all, again now
  connections?(): Record<string, Connection>   // each MCP server as the last doctor found it (D119)
  skills?(): AgentSkill[]            // the skills its agent can call on its own, for the prompt box (D126)
  chat?(spec: ChatSpec): ChatHandle  // one turn of the board's assistant, MCP and web tools only (D205, D212); left out by a runner that cannot run without a shell
}
interface ChatSpec {
  mcp: { url: string; token: string }   // the user MCP on the person's board; the token acts as them for this turn only
  message: string
  instructions: string               // the assistant's prompt, after the agent's own appendSystemPrompt
  resume?: string                    // the conversation to carry on; the runner falls back to a new one
  cwd: string                        // <dataDir>/assistant/<hash of the userId>
  onEvent(e: { type: 'session'; id: string } | { type: 'text'; text: string } | { type: 'tool'; name: string }): void
}
interface ChatHandle {
  readonly done: Promise<{ error?: string }>
  stop(): void
}
interface RunSpec {
  runId: string
  target: Ref
  workspace: string                  // created by the engine, the agent's cwd
  mcp: { url: string; token: string }   // the MCP facade, bound to this Run
  prompt: string                     // the engine's contract and the rule's template, variables filled in
  model?: string                     // the rule's, over the agent's own options (D195)
  effort?: string                    // the rule's, over the agent's own options (D195)
  resume?: string                    // session to pick up (per-item); the runner falls back to a new one
  logPath: string                    // <dataDir>/logs/<runId>.log, named by the engine; the runner writes the agent's output here
  onActivity(): void                 // output seen: lastActivityAt (D34)
  onSession(id: string): void        // the session this Run is in, kept on the Run
  onSpawn(pid: number): void         // the CLI's process group, kept on the Run for the next engine (D137)
}
interface RunHandle {
  readonly exit: Promise<{ code: number | null; signal: string | null }>
  terminate(signal: 'SIGTERM' | 'SIGKILL'): void   // the whole process tree; the engine times the grace (D72)
}

interface AuthPort {
  login(credentials: unknown): Promise<Identity>
  verify(sessionToken: string): Promise<Identity | undefined>
}
```

## 一次規則執行

```mermaid
sequenceDiagram
    participant P as Poller
    participant U as Use cases
    participant S as TrackerPort
    participant R as StorePort
    participant X as RunnerPort
    participant A as Agent CLI
    participant M as MCP facade

    P->>U: tick
    U->>S: list('item', every rule's watch status)
    S-->>U: candidates
    Note over U: skip hold, skip items with a live Run, respect limits and pause
    U->>R: createRun (lease)
    U->>S: transition(ref, watch to claim) with compare-and-set
    U->>X: start(agent, cwd, env, prompt, resume session?)
    X->>A: spawn headless CLI
    A->>M: get_item, list_tasks, list_comments
    A->>M: add_comment, create_task, set_task_status
    M->>U: use case calls, scoped by run token
    loop while running
        U->>R: renewLease
        U->>S: check status and hold (human override?)
    end
    A->>M: report_result(verdict)
    X-->>U: process exit
    Note over U: validate verdict, outcome = f(verdict, exit, state)
    U->>S: transition(ref, claim to target) with compare-and-set
    U->>R: finishRun(outcome, usage)
```

順序刻意是「先建 Run（lease）、再轉 claim status」。中間當機的話，只會留下一個會過期的 Run，item 還在原本的 status，不會卡住。

## 兩個 store

```mermaid
flowchart LR
  subgraph TS["Tracker (sqlite, postgres, mysql, mssql, mongodb or Jira)"]
    WU["WorkUnit"]
    DEP["Dependency"]
    CM["Comment"]
  end
  subgraph RS["Store (sqlite, postgres, mysql, mssql or mongodb)"]
    RUN["Run"]
    ES["engine_state"]
  end
  RUN -- "ref (key only, no FK)" --> WU
```

Jira 模式下 ticket 在 Jira，Run 在 store，兩邊靠 key 互指。tracker 與 store 是兩個 plugin、兩個檔案，各自可換。Run 的 log 不在 store，是 engine 那台機器上的檔案。

## 部署形態

| | local | cloud |
|---|---|---|
| 怎麼跑 | npm CLI，一個 process | container image |
| agent 認證 | 沿用使用者已登入的 claude / codex CLI | API key |
| tracker | sqlite 或 Jira | Jira，或跟 store 同一個 postgres、MySQL、SQL Server、MongoDB |
| store | sqlite | 共用機器時 postgres、MySQL、SQL Server 或 MongoDB（D130、D146） |
| 登入 | 預設不登入，只綁 127.0.0.1 | 設 auth，或放在反向代理後面 |
| 單 instance | 是 | 是，一個 tracker project 一個版子（D66、D155） |

CLI 與 container image 使用同一版。看板由 CLI tarball 提供，`@souzu/web` 留在工作區。beta 的打包與 registry 驗收見 [發版流程](release.md)（D147、D161）。

## 暫定技術棧

最後才確認，目前傾向：

- 語言：TypeScript，Node。
- engine：單一 monolith process，同時 serve REST、MCP、靜態前端。
- 前端：Vue 3 + Vite SPA，打包成靜態檔由 engine serve。不用 Nuxt，因為是 API 後面的管理介面，不需要 SSR。元件用 Nuxt UI（在純 Vue + Vite 底下用，不需要 Nuxt），見 D56。字型是 Bricolage Grotesque，用 `@fontsource-variable` 打包進 bundle，不連 Google Fonts，公司內網也能用（D79）。
- repo：pnpm workspace。
- 工具鏈：Vite+（`vp`），lint、format、type check、測試、build 都走它，見 D27、D28。`.vue` 的 template 型別檢查另外用 vue-tsc（配 `web` 自己的 TS 6），見 D58；git hook 走 `vp config` 與 `vp staged`，見 D53。library 用 `vp pack`（tsdown）打包。
- CLI：`souzu init` 的問答用 `@clack/prompts`，只在 `cli` 套件（D99）。
- 使用者文件：VitePress 2（alpha，跟著 repo 的 Vite 8），在 `packages/docs`，見 D193。

```
packages/
  core/         domain + application (ports live here), no I/O. The public contract for plugins
  testkit/      contract tests that every tracker / store / runner / auth plugin has to pass
  store-rows/   rows of a SQL store read back as core's types, shared by the SQL plugins (D215)
  rest-client/  fetch with a timeout, JSON or text bodies and Link-header pages, for REST sources (D215)
  git-client/   git with a timeout and no terminal, for the engine and plugins that fetch (D248)
  sqlite/       tracker and store plugin
  jira-cloud/   tracker plugin
  postgres/     tracker and store plugin (D130), official: not in the CLI (D146)
  mysql/        tracker and store plugin, official (D146)
  mssql/        tracker and store plugin for SQL Server, official (D146)
  mongodb/      tracker and store plugin, official; needs a replica set (D146)
  claude-cli/   runner plugin
  codex-cli/    runner plugin
  fake-runner/  runner plugin that stands in for an agent, for trying the engine without an LLM
  auth-builtin/ auth plugin: accounts kept in the store
  auth-http/    auth plugin: asks an external API
  server/       composition root as a library: REST, MCP facade (/agent-mcp), user MCP (/mcp),
                engine (Poller and Run supervision), plugin loader, config loading, doctor (D95),
                the built board served at /
  web/          Vue 3 + Vite SPA
  cli/          the `souzu` bin: start [-d], stop, status, doctor, pause, resume, init, plugin add;
                depends on every built-in plugin and carries the built board (D98); the official
                ones (postgres, mysql, mssql, mongodb) are installed with `plugin add` (D146)
  docs/         the user docs site (VitePress, English and 繁體中文), published to GitHub Pages;
                private, never in a release or the image's build output (D193)
Dockerfile      the container image: the CLI from its tarballs, plus the claude and codex CLIs (D100)
docker/         compose.yaml, an example to start from; the image needs no config file (D170)
examples/
  tracker-memory/  third-party tracker plugin, installed from packed tarballs outside the workspace
scripts/
  verify-plugin-example.ts  packs core and testkit, installs them into a copy of the example, runs its contract
  pack-cli.ts               packs the CLI with what it ships and installs it into a folder
  verify-cli-install.ts     installs the CLI outside the workspace with pack-cli.ts, drives `souzu`,
                            `plugin add` of postgres included
```

一個技術一個套件，載入方式與契約見 plugins.md（D44）。store 預設是 `sqlite`，所以 Jira 模式下也要裝 `sqlite`，除非換成別的 store plugin（D88）。auth 的內建實作分成 `auth-builtin` 與 `auth-http`，不登入是省略 `auth`（D89）。

測試用的東西照「誰在用它」分兩種，不合成一包：

- 測試 import 的放進 `testkit`。新的 port 契約（runner、auth）就在這裡加一組 `describeXxxContract`，不另開套件。它依賴測試框架（peer 的 `vitest`，不是 `vite-plus/test`，第三方才不用裝 Vite+），只能當 devDependency。`core` 與 `testkit` 會發佈到 npm，`examples/tracker-memory` 用發佈出去的形狀驗它們（D96）。
- 給 config 載入的假 plugin 一個角色一包，和真的 plugin 並排，例如 `fake-runner`。它走跟真 plugin 同一條載入路徑（D44），runtime 不能帶到測試框架。tracker 有 `sqlite` 可以當假的用，不另做。
- `core/src/testing` 的 stub 只給 core 自己的單元測試用。它不能搬進 `testkit`，因為 `testkit` 依賴 `core`，搬過去會循環依賴。

`core/src` 的內部分法（D40）：分 `domain/` 與 `application/`，`application/` 再分 `ports/`、`use-cases/`、`config/`。目錄隨切片長出來，不預先建空殼。

- `domain/` 只放業務概念與規則，不 import `application`。檔案依概念命名（`work-unit.ts`、`run.ts`），不放 `types.ts`。
- `ports/` 放介面與 adapter 會丟的錯誤，`use-cases/` 一個檔案一個 use case。
- 依賴只往內：`ports` 不 import `use-cases`，use case 之間不互相 import。

sqlite 用 Node 內建的 `node:sqlite`，不另外裝 driver（D42）。schema 用 append-only 的 migration，版本記在 `PRAGMA user_version`。postgres 用 `pg`（node-postgres），migration 一樣 append-only，版本記在 `store_migration` 表，跑之前拿 advisory lock，兩個 engine 同時起來時不會跑兩次（D130）。MySQL 用 `mysql2`，鎖是 `GET_LOCK`；mysql2 沒有 pg 的 `allowExitOnIdle`，連線借出去時 `ref`、還回 pool 時 `unref`，`souzu pause` 這種短指令才會結束（D146）。SQL Server 用 `mssql`（底下是 tedious），連線字串只吃 `Server=host,port;Database=...` 的寫法，鎖是 transaction 裡的 `sp_getapplock`，DDL 在 transaction 裡、失敗整支回復；pool 設 `min: 0` 加一秒的閒置逾時，短指令查完大約兩秒內結束（D146）。MongoDB 用官方的 `mongodb` driver，client 開著就放不掉 event loop，所以 CLI 的短指令（`pause`、`resume`、`stop`、`init`、`plugin add`）做完、輸出送完之後自己 `process.exit`，不靠 event loop 清空；任何會把連線開著的 store plugin 都因此不會卡住短指令（D146）。server 用 Hono，web 是 Vue 3 + Vite SPA，開發時由 Vite 把 `/api` proxy 到 server。

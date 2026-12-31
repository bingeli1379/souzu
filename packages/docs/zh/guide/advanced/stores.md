# Store

Souzu 自己的資料預設存在 SQLite。這篇說明這些資料是什麼，還有怎麼改存到 Postgres、MySQL、SQL Server 或 MongoDB。

## store 是什麼

Souzu 自己用的資料叫 store，裡面有：

- 每次 AI 執行的 Run 紀錄
- 暫停旗標
- 帳號、登入 session 和個人 API token
- 你在看板上存的設定，像 Tracker、Agents、Workflow 和 General 頁

卡片不在這裡。卡片放在 tracker，接 Jira 的話就在 Jira。Run 的 log 檔也不在 store，不管用哪種資料庫，都是這台機器 `logs/` 資料夾裡的檔案。

預設的 store 是資料夾裡的 `store.db`（資料夾預設是 `~/.souzu`）。一個人在自己的電腦上用，不用換。想換機器的時候直接連同一顆資料庫，或是想用資料庫自己的備份工具，才需要換。

## 換的步驟

1. 打開齒輪選單的 **Store**（只有 admin 能開），**Kind** 選你要的資料庫。
2. 如果頁面說這個資料庫還沒安裝，照頁面給的指令裝，下面有[各資料庫的指令](#各資料庫要填什麼)。裝好按 **Check again**，不用重開頁面。用容器跑的話，指令要用 `docker exec` 在容器裡執行，見[用容器跑](/zh/guide/container)。
3. 填連線資料，按 **Switch**。

按下去之後，Souzu 會先試著開那顆資料庫，開得起來才換，不然就留在原本的，並顯示錯誤。換成功的話，Souzu 在同一個 process 裡重新啟動，頁面等它回來。

換之前要先讓 AI 停下來。有 Run 還在跑的時候，Souzu 會擋下來，因為一個 Run 只認它開始時那個 store，換過去之後沒有人能收尾。

Store 頁選的結果加密存在資料夾的 `store.json`，比[設定檔](/zh/reference/config)裡寫的 `store` 優先。

## 各資料庫要填什麼

| 資料庫     | 安裝                               | **Connection string**                                                  |
| ---------- | ---------------------------------- | ---------------------------------------------------------------------- |
| Postgres   | `souzu plugin add @souzu/postgres` | `postgres://user:password@host:5432/souzu`                             |
| MySQL      | `souzu plugin add @souzu/mysql`    | `mysql://user:password@host:3306`                                      |
| SQL Server | `souzu plugin add @souzu/mssql`    | `Server=host,1433;Database=souzu;User Id=user;Password=…;Encrypt=true` |
| MongoDB    | `souzu plugin add @souzu/mongodb`  | `mongodb://user:password@host:27017/?replicaSet=rs0`                   |

**Connection string** 是必填，存檔後不會再顯示，只看得到「已設定」。

除了連線，還有一個選填的欄位，決定 Souzu 的資料放在資料庫裡的哪個地方，空著就是 `souzu`，不存在會自己建：

- Postgres 和 SQL Server 是 **Schema**。
- MySQL 和 MongoDB 是 **Database**。Souzu 的資料放在這個欄位指的 database，不是 connection string 裡指的那個。

同一顆資料庫給好幾個 Souzu 用的話，每一個要填不一樣的值，不然會共用同一批資料。

MongoDB 一定要是 replica set，因為 store 要用到 transaction。只有一個節點的 replica set 也可以。

MySQL 在別台機器或別的 container 裡、又沒有開 TLS 的話，連線時可能會看到提到 RSA public key 的錯誤。在 connection string 最後面加上 `?allowPublicKeyRetrieval=true`，就會接受伺服器傳來的公鑰。中間的網路如果有人能動手腳，他可以換掉那把公鑰、拿到密碼，所以只在你信得過的網路這樣做，不然就開 TLS。MySQL 跟 Souzu 在同一台機器、用 `localhost` 連的，什麼都不用加。

## 換了之後

資料不會跟著搬。換過去的是一個全新的 store，行為跟剛 `souzu init` 完一樣：

- 帳號、登入 session、API token 和 Run 紀錄都是空的。如果看板有開登入，頁面會帶你到設定連結，建立新的第一個 admin。
- 流程是預設流程，規則用的 AI 跟你換之前第一條規則用的是同一個。你改過的流程、Agents 頁和 General 頁的設定都沒有跟來。
- 新的 store 是暫停的，要按 **Resume** 才會開始處理卡片。
- Tracker 也是這個 store 的設定，所以一樣沒有跟來。新的資料庫要是有自己的 tracker（上面四種都有），看板會先用它，一張卡都沒有。要回到原本的 SQLite 或 Jira，到 Tracker 頁選回去，Jira 的 token 要重填。卡片還在原本的 tracker 裡，沒有被動到。

想把設定帶過去，換之前先用齒輪選單的 **Export settings** 存成檔案，換完再用 **Import settings** 匯入。匯出檔不含 token、帳號和卡片，匯入時會列出要補填的 token。

舊的 store 也沒有被動到。再切回去的話，原本的帳號跟設定都還在。

## 金鑰跟搬機器

token、connection string 這類 secret，存進 store 之前會先加密。金鑰來源有兩種：

- 環境變數 `SOUZU_SECRET_KEY`，有設就用它。
- 沒設的話，第一次存 secret 時，Souzu 會在資料夾建一個 `secret.key`（權限 600）。

只拿到資料庫的人解不開這些 secret。但整個資料夾被拿走的話，`secret.key` 也在裡面，所以正式環境建議用環境變數。

金鑰跟資料庫是分開的，金鑰不在資料庫裡。所以只備份資料庫不夠，沒帶金鑰的話，存過的 secret 全部打不開。金鑰換掉了，Souzu 啟動時會說明，到各頁重新填一次 secret 就好。

資料放在外部資料庫的時候，換一台機器是這樣做：

1. 先把舊機器的 Souzu 停掉（`souzu stop`）。同一個 Jira project 只能有一個 Souzu 在接。
2. 把舊機器的 `secret.key`（或同一個 `SOUZU_SECRET_KEY`）、`store.json` 跟設定檔，放進新機器的資料夾。
3. 在新機器 `souzu start`，它會連到同一顆資料庫。

金鑰一定要先放好，再連資料庫。沒有金鑰就在 Store 頁存檔的話，Souzu 會先產生一把新的，資料庫裡原本的 secret 就打不開了。

資料庫自己的備份，用它自己的工具做。要備份的整體流程見[備份與搬家](/zh/guide/daily/backup)。

## 卡片也放進資料庫

Tracker 頁也可以選這四種資料庫來放卡片，放在 store 那一顆或另外一顆都行，見[資料庫](/zh/guide/trackers/database#postgres、mysql、sql-server、mongodb)。

# CLI

這頁列出所有 `souzu` 指令、旗標，還有 CLI 會讀的環境變數。只打 `souzu`、不帶指令，就會執行 `start`。

## 指令

| 指令                         | 作用                                                       |
| ---------------------------- | ---------------------------------------------------------- |
| `souzu init`                 | 問你幾個問題，然後寫出設定檔。                             |
| `souzu start`                | 啟動 engine 跟看板。                                       |
| `souzu stop`                 | 停掉這個 instance 上正在跑的 engine。                      |
| `souzu status`               | 告訴你 engine 有沒有在跑。                                 |
| `souzu doctor`               | 檢查環境，細節看 [doctor 檢查項目](/zh/reference/doctor)。 |
| `souzu pause`                | 暫停 engine。                                              |
| `souzu resume`               | 把暫停的 engine 恢復。                                     |
| `souzu plugin add <package>` | 把 plugin 裝到設定檔旁邊。                                 |

打了不存在的指令，會印出 `unknown command <名稱>` 跟指令清單，exit code 是 1。

## 旗標

| 旗標              | 哪些指令會用         | 作用                                                                                                                     |
| ----------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `--config <file>` | 除了 `init` 以外全部 | 指定要用的設定檔。相對路徑是從你執行指令的資料夾算起，檔案一定要存在。只有 `plugin add` 例外，它只用到檔案所在的資料夾。 |
| `-d`、`--detach`  | `start`              | 放到背景執行。                                                                                                           |
| `--host`          | `start`              | 在所有網路位址上監聽。                                                                                                   |
| `--import <file>` | `start`              | 第一次啟動時匯入一份設定匯出檔。                                                                                         |
| `--kill`          | `pause`              | 連現在正在跑的 Run 也一起停掉。                                                                                          |

## 指令怎麼找到 instance

除了 `init` 以外，所有指令都用同一套方式找設定檔：

- 有帶 `--config <file>`，就是那個檔案。
- 沒帶的話，讀 `SOUZU_DATA_DIR` 指的資料夾裡的 `souzu.config.jsonc`，沒設就讀 `~/.souzu`。跟你在哪個資料夾執行指令無關，所以放在專案資料夾裡的 `souzu.config.jsonc` 不會被讀到。
- 兩個地方都沒有設定檔，就只用預設值跟環境變數。

資料夾的優先順序是：有設 `SOUZU_DATA_DIR` 就用它，再來是設定檔裡的 `dataDir`，最後是 `~/.souzu`。`stop`、`status` 跟 `start -d` 就是靠它找到正在跑的 engine。細節看[設定檔](/zh/reference/config)。

## init

```sh
souzu init
```

它會問：

1. 設定檔跟資料要放的資料夾。預設是 `SOUZU_DATA_DIR`，沒設就是 `~/.souzu`。
2. 只有那個資料夾已經有設定檔時才會問：**Cancel**、**Rewrite the config**（資料留著），或是 **Clear this folder and start over**。清除會刪掉資料夾裡的 item、Run、看板設定跟 clone，但 `.env` 跟 `secret.key` 會留著，放在別處的 store 也不會動。要先把跑在那個資料夾上的 engine 停掉。
3. 登入方式：`none`，或是把帳號存在 Souzu 裡的 `auth-builtin`。
4. port，預設 8787。
5. 預設規則要用的 agent：`claude` 或 `codex`。

問完會寫出 `souzu.config.jsonc`，`server.host` 是 `127.0.0.1`，port 是你填的，選了登入的話還會有 `auth`。同時也會存下預設流程，split 跟 execute 都用你選的 agent。engine 一開始是暫停的，要到看板上按 **Resume**，它才會動卡片。

如果你選的資料夾，其他指令自己找不到，`init` 最後會印一行 `export SOUZU_DATA_DIR=...`，讓你加進 shell 的設定檔。

任何一個問題按 Ctrl+C，`init` 就會結束，而且什麼都不會寫。

## start

```sh
souzu start [--config <file>] [-d] [--host] [--import <file>]
```

啟動 engine，同時提供看板。前景執行的時候，按 Ctrl+C（SIGINT）或是送 SIGTERM 就會正常停掉。啟動完成後會印出資料夾、每個看板用的 tracker 跟規則、store、auth plugin，還有看板的網址。

加 `-d` 會另外開一個背景 process 跑同樣的 engine，等它啟動完就回來。輸出會寫進資料夾裡的 `souzu.log`。最多等 60 秒，process 要是在那之前就結束，會把它印出來的訊息顯示給你。這個 instance 上已經有 engine 在跑，就會拒絕，並要你先 `souzu stop`。

`--host` 讓 server 監聽 `0.0.0.0`，同時把 `server.allowInsecure` 設成 true。原本「監聽 loopback 以外的位址，就一定要登入、要有 https 的 `publicUrl`」這個檢查會被跳過，所以只在你信任的網路上用。同一台機器用 `http://localhost:<port>` 開看板，其他機器就用這台的 IP。

`--import <file>` 在第一次啟動時匯入一份設定匯出檔。只有 instance 還是全新的才會匯入，也就是看板上除了預設流程以外，什麼都還沒存過。否則 `start` 會印出 `skipped importing <file>`，然後照常啟動。匯出檔裡寫成 `${VAR}` 的 secret，匯入時會從環境變數讀。路徑是從你執行指令的資料夾算起。`SOUZU_IMPORT` 的效果一樣，兩個都有設的話以 `--import` 為準。

port 被佔走的話，`start` 會告訴你。如果佔用的是同一個資料夾上的另一個 Souzu，訊息裡會有它的 pid。

## stop

```sh
souzu stop [--config <file>]
```

對這個 instance 的 engine 送 SIGTERM，最多等 10 秒，還沒結束就改送 SIGKILL。前景執行的 engine 也停得掉，因為每個 engine 都會在資料夾裡寫一個 `souzu.pid`。沒有 engine 在跑的時候也是 exit 0。

## status

```sh
souzu status [--config <file>]
```

印出這個 instance 上有沒有 engine 在跑。在跑的時候，同一行還會有 pid 跟 log 檔的路徑。exit code 在跑是 0，沒在跑是 3。

## doctor

```sh
souzu doctor [--config <file>]
```

把所有檢查都跑完，再把結果全部列出來。只要有任何一項是 error，exit code 就是 1，否則是 0，warning 不影響。每一項檢查的說明在 [doctor 檢查項目](/zh/reference/doctor)。

## pause 跟 resume

```sh
souzu pause [--config <file>] [--kill]
souzu resume [--config <file>]
```

兩個指令都是把暫停旗標寫進 store，不用連到 engine，正在跑的 engine 下一輪就會讀到。暫停期間不會再開始新的 Run。

預設是讓現在正在跑的 Run 自己做完。加 `--kill` 就會立刻停掉每一個 Run，卡片留在原本的欄位，`resume` 之後再接著做。指令會印出停掉了幾個 Run，還有是哪幾個。

## plugin add

```sh
souzu plugin add <package> [--config <file>]
```

在設定檔所在的資料夾執行 `npm install --save-exact <package>`。沒帶 `--config` 的時候，那個資料夾是 `SOUZU_DATA_DIR` 指的資料夾，沒設就是 `~/.souzu`。設定檔不一定要已經存在。資料夾跟 `package.json` 都還沒有的話，指令會先建好。Souzu 會先在那個資料夾找 plugin，所以每個 instance 可以裝自己的。

官方的 `@souzu/*` plugin 會裝成跟你的 CLI 同一個版本。沒給套件名稱的話，指令會印出用法。

要有 `npm` 在你的 PATH 裡。看板的 Store 跟 Tracker 頁，會替每個還沒裝的官方 plugin 顯示完整的安裝指令。

## 環境變數

| 變數               | 作用                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------ |
| `SOUZU_DATA_DIR`   | 設定檔跟資料所在的資料夾，會蓋過設定檔裡的 `dataDir`。預設是 `~/.souzu`。                                    |
| `SOUZU_HOST`       | 蓋過 `server.host`。                                                                                         |
| `SOUZU_PORT`       | 蓋過 `server.port`。                                                                                         |
| `SOUZU_PUBLIC_URL` | 蓋過 `server.publicUrl`。                                                                                    |
| `SOUZU_SECRET_KEY` | 用來加密看板上存的 secret 的金鑰。沒設的話，第一次存 secret 時 Souzu 會產生一把，放在資料夾的 `secret.key`。 |
| `SOUZU_IMPORT`     | `start` 要匯入的設定匯出檔，跟 `--import` 一樣。                                                             |

值是空字串就當作沒設。環境裡已經有的變數，會蓋過設定檔旁邊 `.env` 裡的同名變數，細節看[設定檔](/zh/reference/config)。

`SOUZU_SECRET_KEY` 每次都要設成同一個值。用一把金鑰存下的 secret，換另一把就打不開，Souzu 會要你把金鑰放回去，或是重新輸入 secret。

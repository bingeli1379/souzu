# 發佈

plugin 做好、想讓別人從 npm 裝的時候看這篇：名字怎麼取、`package.json` 要放什麼，還有版本跟授權的事。

## 取名字

第三方 plugin 慣例叫 `souzu-plugin-<名字>`，發佈在自己的 scope 底下的話是 `@<你的 scope>/souzu-plugin-<名字>`。`@souzu/` 這個 scope 是官方 plugin 用的，不要發在那裡。engine 本身不檢查名字，設定裡填什麼套件名它就載什麼，所以這個慣例只是方便別人找到你的 plugin。

## 套件本身

從 `examples/tracker-memory` 的 `package.json` 改起，換掉名字跟版本。範例寫了 `"private": true`，免得不小心被發佈出去，你自己那份要把這行拿掉。其餘要注意的有：

- `"type": "module"`，套件是 ESM。
- `exports` 指到 build 出來的 JavaScript，不是 TypeScript。engine 是用 `import()` 載入的，裡面的東西 Node 要能直接跑。
- `files` 寫 `dist`，只有 build 結果會被發出去。
- default export 是 `definePlugin(...)` 的結果，`apiVersion` 寫 `1`。

`@souzu/core` 放在 `peerDependencies`，`devDependencies` 另外放一份給 build 跟測試用：

```json
{
  "devDependencies": {
    "@souzu/core": "1.0.0-beta.7",
    "@souzu/testkit": "1.0.0-beta.7",
    "vitest": "5.1.0"
  },
  "peerDependencies": {
    "@souzu/core": "1.0.0-beta.7"
  }
}
```

`@souzu/testkit` 跟 `vitest` 只有你的測試會用，留在 `devDependencies`。

為什麼用 peer dependency：npm 會把 peer 一起裝在設定檔旁邊，跟你的 plugin 放在一起，這樣 plugin 就是對著跟 engine 同一份 `@souzu/core` 的型別寫的。官方 plugin 也是這樣宣告的。你丟的錯誤，像 `NotFound`、`StatusConflict`，身上帶著 engine 會檢查的記號，所以就算你的 plugin 最後帶了自己的一份 core，`instanceof` 照樣認得。

## 版本

`@souzu/core` 跟範例一樣寫確切的版本。testkit 依賴的也是某一個確切版本的 core，所以兩個要放在同一版、一起升。Souzu 現在還在 beta，`@souzu/core` 跟 `@souzu/testkit` 都發在 `beta` tag 底下，所以對著 `1.0.0-beta.7` 寫的 plugin，就寫剛好這一版。

`apiVersion` 是另一個數字，目前是 `1`。engine 要求它跟自己的一模一樣，不一樣就不載入。你換到比較新的 core 時，套件自己的版本也要跟著升，並在 README 寫清楚這版支援哪些 Souzu 版本。

## 授權

哪個套件用什麼授權：

| 套件                            | 授權          |
| ------------------------------- | ------------- |
| `@souzu/core`、`@souzu/testkit` | Apache-2.0    |
| engine、CLI、看板、官方 plugin  | AGPL-3.0-only |

你的 plugin 只 import `@souzu/core`，測試用 `@souzu/testkit`，這兩個都是 Apache-2.0。如果你從官方 plugin 複製程式碼過來，像 `@souzu/sqlite`，那些程式碼是 AGPL-3.0-only，授權條款會跟著過來。要注意的是，plugin 執行時會跟 AGPL 的 engine 跑在同一個 process 裡。如果你的 plugin 要閉源或用跟 AGPL 不相容的授權，這點會不會有影響，建議先問過懂授權的律師，這份文件沒辦法替你判斷。你自己選的授權，記得在套件裡寫 `license` 欄位、放一份 `LICENSE`，使用者才看得到。

## Build 跟發佈

```sh
npm run build
npm pack --dry-run
npm publish
```

`npm pack --dry-run` 會列出 tarball 裡會放什麼。你應該看到 `package.json`、你的 `LICENSE` 跟 `dist/` 裡的檔案，而不是原始碼跟測試。有 scope 的套件在 npm 上預設是私有的，要公開的話，第一次發佈時要加 `--access public`。

發佈之前，先[跑契約測試](/zh/extend/contract-tests)，再用乾淨的安裝檢查一次 build 出來的 plugin。在自己的 checkout 裡過了，裝起來還是可能壞掉，像是 `files` 漏了 `dist`。

## 別人怎麼裝

跑 Souzu 的人這樣裝你的 plugin：

```sh
souzu plugin add souzu-plugin-memory
```

這會在設定檔所在的資料夾執行 `npm install --save-exact`。要裝在某一份設定檔旁邊就加 `--config`。用 container 的話，同一個指令在 container 裡面跑：

```sh
docker exec souzu souzu plugin add souzu-plugin-memory
```

接著在選這個角色的地方填套件名：Tracker、Store 或 Agents 頁的 **Another plugin**，或是設定檔的 `auth`。每個角色該填在哪，看 [Plugin 是什麼](/zh/extend/plugins)。填好之後，用 `souzu doctor` 確認它載得起來。

## 共用的小工具

Souzu 自己的 plugin 共用的東西放在另外三個公開的 package，你的 plugin 也可以用。`@souzu/store-rows` 把 SQL 資料庫讀出來的資料轉成 core 的型別（Run、Account、Comment 等），給接在 SQL 資料庫上的 store 或 tracker 用。`@souzu/rest-client` 是帶逾時的 fetch，回應不是 JSON 時保留原文，也會照 `Link` header 翻頁，給接在 REST API 後面的 issue 來源用。`@souzu/git-client` 用來執行 git，有逾時，不會停下來等人輸入密碼，失敗時給的是 git 自己的錯誤那一行，給要從 repo 抓東西的 plugin 用。版本要跟 core 一起升。

<script setup>
import { data as fields } from '../../reference/config-schema.data'
</script>

# 設定檔

`souzu.config.jsonc` 只放 Souzu 在 store 打開、或是有人登入之前就得知道的事：資料放哪、監聽哪個位址跟 port、要不要登入、用哪個 store。其他的都存在 store 裡，在看板上改。細節看[不在設定檔裡的東西](#不在設定檔裡的東西)。

`souzu init` 會幫你寫好這個檔案。之後可以自己改，改完要重新啟動才會生效。

## 設定檔在哪裡

- 有帶 `--config <file>`，就是那個檔案，檔案一定要存在。
- 沒帶的話，讀 `SOUZU_DATA_DIR` 指的資料夾裡的 `souzu.config.jsonc`，沒設就讀 `~/.souzu`。不會去找你執行指令的那個資料夾。
- 完全沒有檔案的話，Souzu 只用預設值跟環境變數。

細節看 [CLI 指令](/zh/reference/cli)。

## 欄位

這張表是用 Souzu 驗證設定檔的那份 schema 直接產生的，所以一定跟你看的這一版文件對得上。說明欄是 schema 裡的原文，所以是英文。

<table>
  <thead>
    <tr>
      <th>Key</th>
      <th>型別</th>
      <th>必填</th>
      <th>可用的值</th>
      <th>說明</th>
    </tr>
  </thead>
  <tbody>
    <tr v-for="field in fields" :key="field.key">
      <td><code>{{ field.key }}</code></td>
      <td><code>{{ field.type }}</code></td>
      <td>{{ field.required ? '是（上一層有寫的話）' : '' }}</td>
      <td><code v-if="field.constraint">{{ field.constraint }}</code></td>
      <td>{{ field.description }}</td>
    </tr>
  </tbody>
</table>

表裡沒有的 key 會報錯，Souzu 會拒絕啟動，並告訴你是哪個 key。

檔案是可以寫註解、也可以有尾逗號的 JSON。可以寫 `$schema` 這一行，`souzu init` 會幫你寫，編輯器就能驗證跟自動補完。

`plugin` 是 npm 套件名稱，或是已經 build 好的 plugin 資料夾，相對路徑從設定檔所在的資料夾算起。`options` 是那個 plugin 自己的選項，會原封不動交給它。

## 範例

```jsonc
{
  "$schema": "https://unpkg.com/@souzu/cli@<version>/souzu.config.schema.json",
  "version": 1,
  "server": { "host": "127.0.0.1", "port": 8787 },
  "auth": { "plugin": "@souzu/auth-builtin", "session": { "ttl": "7d" } },
}
```

## 環境變數會蓋過檔案

| 變數               | 蓋過的欄位         |
| ------------------ | ------------------ |
| `SOUZU_DATA_DIR`   | `dataDir`          |
| `SOUZU_HOST`       | `server.host`      |
| `SOUZU_PORT`       | `server.port`      |
| `SOUZU_PUBLIC_URL` | `server.publicUrl` |

值是空字串就當作沒設。靠這四個變數，跑在 container 裡可以完全不用設定檔。

`dataDir` 的相對路徑從設定檔所在的資料夾算起。資料夾的優先順序是：有設 `SOUZU_DATA_DIR` 就用它，再來是 `dataDir`，最後是 `~/.souzu`。用 `--config` 指到別處的設定檔，並不會自己把資料夾也一起搬過去。

## 監聽 localhost 以外的位址

`server.host` 是 `localhost`、`::1` 或 `127.x.x.x` 的時候，沒有額外的要求。其他位址一律拒絕，除非符合下面其中一個：

- 有設 `auth`，而且 `server.publicUrl` 是 https 的位址。這是給放在處理 TLS 的 proxy 後面的 server。
- `server.allowInsecure` 是 `true`。這是給 container 用的，前提是它的 port 只對外開在主機的 loopback 上。

`souzu start --host` 會監聽 `0.0.0.0`，並且幫你把 `allowInsecure` 設起來。

`server.port` 沒寫就是 8787。有設 `auth` 但沒寫 `session.ttl` 的話，登入有效 7 天。時間長度是整數加上單位 `m`、`h` 或 `d`，或是 `never`。

## `${VAR}` 跟 `.env`

檔案裡的字串值可以寫 `${VAR}`，Souzu 讀檔之前會先換成同名的環境變數。變數名稱由字母、數字跟 `_` 組成，不能用數字開頭。變數沒設的話，Souzu 會拒絕啟動，並說是哪個 key、哪個變數。

```jsonc
{ "server": { "publicUrl": "${PUBLIC_URL}" } }
```

Souzu 也會讀跟設定檔放在同一個資料夾的 `.env`。環境裡已經有的變數，會蓋過 `.env` 裡的同名變數。`souzu init` 清除資料夾的時候，會把 `.env` 留著。

想讓 token 不要出現在設定檔裡，就用 `${VAR}`。plugin 的 `options` 也會做同樣的取代。

## store 是怎麼決定的

看板的 Store 頁可以選 store。選過的話，就以它為準，蓋過檔案裡的 `store`，`souzu doctor` 跟 `souzu start` 會標上 `(picked on the Store page)`。兩邊都沒有的話，store 就是資料夾裡的 `@souzu/sqlite`。

## 不在設定檔裡的東西

tracker、流程跟規則、status 對照、agent、repository、輪詢間隔跟各種上限，都存在 store 裡。到看板上的齒輪選單去改。細節看 [Store](/zh/guide/advanced/stores) 跟[流程](/zh/guide/concepts/flow)。

你在看板上填的 secret，會用 `SOUZU_SECRET_KEY` 加密，沒設的話就用資料夾裡 `secret.key` 的金鑰。細節看[安全性](/zh/guide/advanced/security)。

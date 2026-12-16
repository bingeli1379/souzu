# 自訂

卡片放在 Souzu 沒有內建支援的地方，可以用 tracker plugin 接進來。它是一個 npm 套件，告訴 Souzu 怎麼在那個系統上讀寫卡片。

## 怎麼用

1. 把套件裝在 config 旁邊：

   ```sh
   souzu plugin add souzu-plugin-memory
   ```

   用 `--config` 起的話，這裡也帶一樣的 flag。套件會裝到哪，看 [Plugin](/zh/extend/plugins#在哪裡指定-plugin)。

2. 打開齒輪選單的 **Tracker**，**Kind** 選 **Another plugin**。
3. 填套件名稱。也可以填 build 好的 plugin 資料夾路徑，`~` 代表家目錄，相對路徑從 config 所在的資料夾算。
4. 填好 plugin 要的欄位，存檔。

plugin 跑在 Souzu 裡面，權限跟 Souzu 一樣，只裝你信得過的。細節看[安全性](/zh/guide/advanced/security)。

換過去的條件跟其他 tracker 一樣：看板要是空的，而且沒有 AI 在跑。裝完跑一次 [`souzu doctor`](/zh/reference/doctor)，看 plugin 載不載得起來。

## 自己寫一個

[Tracker plugin](/zh/extend/tracker-plugin) 用一個完整的例子從頭帶一遍。

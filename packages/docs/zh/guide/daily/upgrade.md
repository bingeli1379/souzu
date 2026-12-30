# 升級

這篇說明怎麼把 Souzu 升到新版：先備份，再升級 CLI 或 image，最後把 plugin 裝成同一版。

每一版改了什麼寫在[版本紀錄](https://github.com/bingeli1379/souzu/blob/main/CHANGELOG.md)，升級前先看過。Souzu 還在 beta，新版可能會改到設定檔或資料格式，舊資料不一定能沿用。如果新版用舊資料啟動不了，就開一個新的 instance。

## 用 npm 裝的

1. 關掉 engine。正在跑的執行會被中斷，想讓它們做完的話，先暫停，等它們跑完再關：

   ```sh
   souzu pause
   souzu stop
   ```

2. [備份](/zh/guide/daily/backup)。Souzu 打開資料庫時會把它更新成新的格式，要回到舊版只能靠備份。
3. 裝新版：

   ```sh
   npm install --global @souzu/cli@beta
   ```

4. 有裝官方 plugin 的話，每個都重裝一次，會裝成跟 CLI 同一個版本：

   ```sh
   souzu plugin add @souzu/github
   ```

   平常用 `--config` 啟動的話，這裡也要帶一樣的 flag。

5. 檢查過再啟動：

   ```sh
   souzu doctor
   souzu start
   ```

6. 剛剛有暫停的話，到看板按 **Resume**。

plugin 停在舊版可能會載入失敗，訊息裡會有 `check export`，還有它要的 `apiVersion`。官方 plugin 照第 4 步重裝就好。其他的 plugin，要裝作者替這一版 Souzu 出的版本。

## 用 Docker 跑的

資料都在 `souzu-data` 這個 volume，所以換掉容器、留著 volume 就好：

```sh
docker pull ghcr.io/bingeli1379/souzu:beta
docker stop souzu
docker rm souzu
```

plugin 也裝在 volume 裡，會停在舊版。啟動新的容器之前，每個都重裝一次：

```sh
docker run --rm -v souzu-data:/data ghcr.io/bingeli1379/souzu:beta \
  souzu plugin add @souzu/postgres
```

接著照[第一次啟動](/zh/guide/container)的 `docker run` 再跑一次。

## 退回舊版

用版本號裝回舊的，例如 `npm install --global @souzu/cli@1.0.0-beta.15`，plugin 也重裝一次，再把備份放回去。新版用過的資料，不要拿給舊版開。

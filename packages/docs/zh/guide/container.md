# Docker

不想在電腦上裝 Node 的話，也可以直接跑容器。image 在 `ghcr.io/bingeli1379/souzu`，amd64 跟 arm64 都有，不用另外準備設定檔：

```sh
docker run -d --name souzu -p 127.0.0.1:8787:8787 \
  -v souzu-data:/data \
  ghcr.io/bingeli1379/souzu:beta
```

跑起來之後打開 `http://127.0.0.1:8787` 就是看板。

這樣跑的話，看板只會開在本機的 loopback 上，所以不用登入。資料都存在 `souzu-data` 這個 Docker volume 裡，容器刪掉重建也不會不見。

要注意的是，容器裡沒有你電腦上已經登入的 AI 帳號可以用。開始前要先到齒輪選單的 **Agents**，貼上 API key。Claude Code 也可以貼 `claude setup-token` 產生的 OAuth token。

## 安裝 plugin

在看板上選了需要 plugin 的 tracker 或資料庫時，頁面上會給你一行安裝指令，拿到容器裡執行就好，例如：

```sh
docker exec souzu souzu plugin add @souzu/postgres
```

plugin 一樣是裝在 volume 裡，重建容器也還會在。

## 沿用別台的設定

如果想讓新的容器直接套用另一台的設定，先在原本那台用齒輪選單的 **Export settings** 匯出檔案，再掛進新的容器：

```sh
docker run -d --name souzu -p 127.0.0.1:8787:8787 \
  -v souzu-data:/data \
  -v "$PWD/souzu-settings.json:/import/souzu-settings.json:ro" \
  -e SOUZU_IMPORT=/import/souzu-settings.json \
  ghcr.io/bingeli1379/souzu:beta
```

只有第一次啟動、還沒存過任何設定時才會匯入。之後重開不會蓋掉你在看板上改過的設定。

匯出的檔案不會包含 token。需要 token 的地方寫成 `${變數名}`，Souzu 會從容器的環境變數讀進來。

要換成新版的 image，看[升級](/zh/guide/daily/upgrade#用-docker-跑的)。

## 從原始碼建置

```sh
docker compose -f docker/compose.yaml up --build
```

## 時區

Container 預設用 UTC。卡片停了幾個工作天是照 container 的時區算的，要照台灣時間換日，在 `docker run` 加上 `-e TZ=Asia/Taipei`。

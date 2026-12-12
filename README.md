# Souzu

Souzu 把工作單交給本機的 Claude Code 或 Codex CLI。你在看板上移動卡片，engine 依流程規則派工，跑完把結果、留言和 Run 紀錄寫回看板。SQLite 可以直接用。也能接 Jira Cloud，或從 GitHub Issues、GitLab Issues 拉卡。

## 安裝 beta

需要 Node.js 24 以上，以及你要用的 agent CLI。官方安裝方式見 [Claude Code](https://code.claude.com/docs/en/setup) 與 [Codex CLI](https://learn.chatgpt.com/docs/cli)。

```sh
npm install --global @souzu/cli@beta
souzu init
souzu doctor
souzu start
```

在瀏覽器開啟 `http://127.0.0.1:8787`，或用啟動時印出的網址。在齒輪選單的 Agents 設好登入方式，再按 Resume。建一張卡，移到 Ready to Split，等拆好的 task 到 Split Review。檢查並放行後，agent 會執行 task，把卡送到 In Review。

本機可以沿用你已經登入的 CLI 帳號。共用或自動化部署用 API key，適用條款見 [Claude 與 Codex 的認證方式](docs/security-and-auth.md#claude-的認證方式)。

## 擴充

SQLite 和 Jira Cloud 跟 CLI 一起裝。Postgres、MySQL、SQL Server、MongoDB、GitHub Issues、GitLab Issues 可從 Store 或 Tracker 設定頁選擇，再執行頁面給的安裝指令。

```sh
souzu plugin add @souzu/postgres
```

官方 plugin 預設跟目前的 Souzu 版本。若以 `--config` 開了獨立的 instance，裝 plugin 時用相同的 `--config`。第三方 plugin 的開發請看 [Plugin 開發指南](docs/plugin-development.md)。

## 容器

image 在 `ghcr.io/bingeli1379/souzu`，amd64 與 arm64 都有。先在一個資料夾放 `souzu.config.jsonc`：

```jsonc
{
  "version": 1,
  "dataDir": "/data",
  // The engine listens on every address inside the container; the port below is published on
  // the host loopback only, which is what allowInsecure owns.
  "server": { "host": "0.0.0.0", "port": 8787, "allowInsecure": true },
}
```

在那個資料夾啟動：

```sh
docker run -d --name souzu -p 127.0.0.1:8787:8787 \
  -v "$PWD/souzu.config.jsonc:/instance/souzu.config.jsonc:ro" \
  -v souzu-data:/data \
  ghcr.io/bingeli1379/souzu:beta
```

要從這份原始碼建置，改用 `docker compose -f docker/compose.yaml up --build`。

預設只把看板發佈到主機的 loopback，資料存在 Docker volume。到 Agents 頁填入 API key 後再開工。Beta 的 config 與資料格式可能變動，升版前請保留你要的資料，並用新的 instance 重新開始。

## 授權

engine、CLI、看板與官方 plugin 採 [AGPL-3.0-only](LICENSE)。[`@souzu/core`](packages/core/LICENSE) 和 [`@souzu/testkit`](packages/testkit/LICENSE) 採 Apache-2.0。

開發請看 [設計文件](docs/README.md)、[發版流程](docs/release.md)與[貢獻須知](CONTRIBUTING.md)。

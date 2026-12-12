# S14 發版

第一版是 `1.0.0-beta.1`。所有發佈套件用同一版，npm 用 `beta` tag。正式版等作者試過 beta 再發（D147）。npmjs.com 在套件第一次發佈、還沒有 `latest` 時，會把 `latest` 一起指到那一版，而且 `latest` 刪不掉，所以第一個 beta 發出去後，不指定 tag 也會裝到它，直到正式版把 `latest` 蓋掉（D166）。`@souzu/web` 是工作區內的私有套件，看板由 CLI 的 tarball 提供。

## 打包與驗證

從 repo 根目錄執行。套件順序讓 runtime 依賴先發佈，CLI 最後發佈。

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm verify:cli-install
pnpm verify:plugin-example

(
  set -e
  out="$(mktemp -d)"
  for pkg in core testkit server sqlite jira-cloud claude-cli codex-cli fake-runner auth-builtin auth-http postgres mysql mssql mongodb github gitlab cli; do
    pnpm --dir "packages/$pkg" pack --pack-destination "$out"
  done
  printf '%s\n' "$out"
)
```

查每份 tarball 的 `package/package.json`、`package/LICENSE` 與 `package/dist/`。CLI 另有 `package/web/` 與 `package/souzu.config.schema.json`。所有同工作區的 runtime dependencies 與 peer dependencies 應指向這次的確切版本。

## 發佈 beta

npm 帳號須能發佈到 `@souzu`。第一次以可發佈的帳號確認 scope 權限，並指定已登入且可寫入的容器 registry 路徑。

- 按上面的套件順序，對該次打包的各檔執行 `npm publish <tarball> --access public --tag beta`。中斷時先用 `npm view <name>@<version> version` 查哪一份已到 registry，再從缺的那一份接著發。
- image 是 `ghcr.io/bingeli1379/souzu`，要先用有 `write:packages` 的 classic token `docker login ghcr.io`。從這版的 tag checkout 出來建置，同時建 amd64 與 arm64 並推上去：`docker buildx build --platform linux/amd64,linux/arm64 -t "$IMAGE:<版本>" -t "$IMAGE:beta" --push .`，`IMAGE` 是上面的路徑。只建本機架構的話，amd64 的主機拉不到能跑的 image。第一次推上去的 package 預設是 private，要到 GitHub 的 package 設定改成 public（D166）。
- 在乾淨環境用 `npm install -g @souzu/cli@beta`，照使用說明啟動、開看板、建卡，再執行 `souzu plugin add @souzu/postgres`。確認裝到同版，並用 `npm view @souzu/cli dist-tags` 確認 `beta` 指向這一版。
- 從 registry 做一次 `docker pull "$IMAGE:1.0.0-beta.1"`，用 `docker/souzu.config.jsonc` 起一個新的容器，確認看板能開。要在衍生 image 內安裝官方 plugin 時，用 `souzu plugin add <name> --config /instance/souzu.config.jsonc`，讓 engine 在設定檔旁找到它。

# S14 發版

第一版是 `1.0.0-beta.1`。所有發佈套件用同一版，npm 用 `beta` tag。正式版等作者試過 beta 再發（D147）。npmjs.com 在套件第一次發佈、還沒有 `latest` 時，會把 `latest` 一起指到那一版，而且 `latest` 刪不掉，所以第一個 beta 發出去後，不指定 tag 也會裝到它（D166）。正式版出來之前，每發一個 beta 就把 `latest` 一起帶到這一版，不指定 tag 的人才不會一直裝到最舊的 beta（D174）。`@souzu/web` 是工作區內的私有套件，看板由 CLI 的 tarball 提供。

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
  for pkg in core testkit store-rows rest-client git-client server sqlite jira-cloud claude-cli codex-cli fake-runner auth-builtin auth-http postgres mysql mssql mongodb github gitlab cli; do
    pnpm --dir "packages/$pkg" pack --pack-destination "$out"
  done
  printf '%s\n' "$out"
)
```

查每份 tarball 的 `package/package.json`、`package/LICENSE` 與 `package/dist/`。CLI 另有 `package/web/` 與 `package/souzu.config.schema.json`。所有同工作區的 runtime dependencies 與 peer dependencies 應指向這次的確切版本。

## 發佈 beta

發版的 commit 與 `v<版本>` tag 在本機做好之後，`git push origin main v<版本>` 就是整個發佈（D188）。tag 推上去會觸發 `.github/workflows/release.yml`：先看 `main` 上一次跑完的 `ci`，不是綠的就停下來不發，等它綠了再到 Actions 按 Re-run；接著裝 npm 11.21.3（用 trusted publishing 搬 `latest` 要 11.21 以上），跑 `pnpm check` 與 `pnpm test`，登入 ghcr，再跑 `scripts/publish.ts`。npm 用 GitHub 的 OIDC 身分登入（trusted publishing），沒有 token，也不用在瀏覽器確認；套件公開、repo 公開，provenance 自動附上。

`scripts/publish.ts` 先確認所有套件同一版、`v<版本>` 的 tag 存在，而且 `packages`、`Dockerfile`、`docker`、lockfile 跟 tag 一致，不對就停下來什麼都不發。接著 build、照上面的套件順序打包發佈，dist-tag 取自版本的 prerelease 名稱（`-beta.N` 就是 `beta`，正式版是 `latest`），registry 上已經有這一版的套件會跳過，所以失敗後在 Actions 上 re-run 就會從缺的那份接著發。發的是 beta 而 `latest` 還指著某個 beta 時，npm 都發完後把每份的 `latest` 移到這一版；`latest` 已經是正式版就不動。再建 amd64 與 arm64 的 `ghcr.io/bingeli1379/souzu:<版本>` 與 `:<dist-tag>` 推上去，最後用 `gh` 替 `v<版本>` 建 GitHub Release，內容是 `CHANGELOG.md` 這一版那段，還沒有正式版時 beta 標成 Latest，有了之後 beta 才標 Pre-release，已經有 Release 就跳過（D175）。

第一次要在 npmjs.com 與 GitHub 各設一次：

- 20 個套件各自到 Settings → Trusted publishing 加一個 GitHub Actions 的 trusted publisher：使用者 `bingeli1379`、repo `souzu`、workflow `release.yml`，environment 留空，允許的動作勾 `npm publish` 與 Allow npm dist-tag（預設是關的）。npm 存檔時不檢查，填錯要到發佈時才會失敗；新建的設定兩天內沒有成功發佈過一次就會失效。trusted publishing 會比對 `package.json` 的 `repository.url`，每個套件都寫著這個 repo。
- 新的套件還沒有設定頁可以填 trusted publisher，推 tag 之前要先在本機發一次：`npm login`，到那個套件的資料夾跑 `pnpm build`、`pnpm pack --out /tmp/new.tgz`、`npm publish /tmp/new.tgz --access public --tag beta`，再照上一條設好。沒先發的話，腳本會停在那一份，排在前面的已經發出去了（用 token 登入的本機發佈不受影響）。
- ghcr 的 `souzu` image 在 package 設定的 Manage Actions access 給 `souzu` repo Write，workflow 的 `GITHUB_TOKEN` 才推得上去。

本機還是可以跑 `pnpm release:publish`，例如 Actions 壞掉的時候：npm 沒登入就先 `npm login`，每一份都要在瀏覽器確認，沒有終端機的 shell 會回 `EOTP`（D166），`docker login ghcr.io` 要有 `write:packages` 的 classic token，`gh` 用 repo 主人 `bingeli1379` 的登入。加 `--no-image` 就只發 npm；加 `--dry-run` 只讓 npm 檢查每份 tarball，不發也不建 image。第一次推上去的 image package 預設是 private，要到 GitHub 的 package 設定改成 public（D166）。
- npm 有時會把某一份放進自動審核，頁面上顯示「Validating」，審完之前拿不到；這時重跑腳本會得到 `E409`，等它審完就好。發好了沒要看 tarball 拿不拿得到，不是看版本列表（D169）。
- 在乾淨環境用 `npm install -g --prefer-online @souzu/cli@beta`（剛發完時本機快取會讓 npm 找不到新版），照使用說明啟動、開看板、建卡，再執行 `souzu plugin add @souzu/postgres`。確認裝到同版，並用 `npm view @souzu/cli dist-tags` 確認 `beta` 指向這一版。
- 從 registry 做一次 `docker pull "$IMAGE:<版本>"`，照 README 的 `docker run` 起一個新的容器，確認看板能開；doctor 用 `docker run <image> souzu doctor`。官方 plugin 用 `docker exec <容器> souzu plugin add <name>` 裝進 `/data` volume（D170）。

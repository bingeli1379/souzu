# Upgrade

How to move an instance to a newer version of Souzu: back up, upgrade the CLI or the image, then bring its plugins to the same version.

The [changelog](https://github.com/bingeli1379/souzu/blob/main/CHANGELOG.md) lists what each version changes. Read it first. While Souzu is in beta, a version can change the config file or the data in a way older data doesn't survive. If the new version doesn't start on your old data, start a new instance instead.

## With npm

1. Stop the engine. Runs still going are cut off, so pause first and let them finish if you want to keep their work:

   ```sh
   souzu pause
   souzu stop
   ```

2. [Back up](/guide/daily/backup). Souzu updates its databases when it opens them, and there is no way back other than your copy.
3. Install the new version:

   ```sh
   npm install --global @souzu/cli@beta
   ```

4. If you added official plugins, add each one again. That installs the version that matches your CLI:

   ```sh
   souzu plugin add @souzu/github
   ```

   If you start Souzu with `--config`, pass the same flag here.

5. Check, then start:

   ```sh
   souzu doctor
   souzu start
   ```

6. Press **Resume** on the board if you paused it.

A plugin left on an old version may refuse to load. The message says `check export` and names the `apiVersion` it expected. Step 4 fixes that for an official plugin. For any other, install a version its author made for this Souzu.

## With Docker

Everything is in the `souzu-data` volume, so you replace the container and keep the volume:

```sh
docker pull ghcr.io/bingeli1379/souzu:beta
docker stop souzu
docker rm souzu
```

Plugins are in the volume too, and stay on their old version. Add each one again before you start the new container:

```sh
docker run --rm -v souzu-data:/data ghcr.io/bingeli1379/souzu:beta \
  souzu plugin add @souzu/postgres
```

Then run the same `docker run` command as the [first time](/guide/container).

## Going back

Install the old version by its number, such as `npm install --global @souzu/cli@1.0.0-beta.15`, add its plugins again, and put your backup back. Don't open data the new version has already used with an old one.

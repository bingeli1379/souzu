# Docker

If you'd rather not install Node, run the container instead. The image is `ghcr.io/bingeli1379/souzu`, built for amd64 and arm64, and it needs no config file:

```sh
docker run -d --name souzu -p 127.0.0.1:8787:8787 \
  -v souzu-data:/data \
  ghcr.io/bingeli1379/souzu:beta
```

Open `http://127.0.0.1:8787` and you're on the board.

Run this way, the board is only published on the host's loopback, so there's no sign-in. All data lives in the `souzu-data` Docker volume and survives the container being removed and rebuilt.

There's no AI account already signed in inside the container. Before you start, open **Agents** in the gear menu and paste an API key. Claude Code also takes an OAuth token from `claude setup-token`.

## Install plugins

When you pick a tracker or database on the board that needs a plugin, the page gives you a one-line install command. Run it inside the container, for example:

```sh
docker exec souzu souzu plugin add @souzu/postgres
```

Plugins are installed in the volume too, so they survive a rebuilt container.

## Bring settings over from another instance

To start a new container with another instance's settings, save them there with **Export settings** in the gear menu, then mount the file:

```sh
docker run -d --name souzu -p 127.0.0.1:8787:8787 \
  -v souzu-data:/data \
  -v "$PWD/souzu-settings.json:/import/souzu-settings.json:ro" \
  -e SOUZU_IMPORT=/import/souzu-settings.json \
  ghcr.io/bingeli1379/souzu:beta
```

The file is imported only on the first start, before any settings have been saved. Later restarts never overwrite what you've changed on the board.

The exported file carries no tokens. Where a token is needed, write `${VARIABLE_NAME}` and Souzu reads it from the container's environment.

To move to a newer image, see [Upgrade](/guide/daily/upgrade#with-docker).

## Build from source

```sh
docker compose -f docker/compose.yaml up --build
```

## Time zone

The container runs on UTC by default, and how many working days a card has sat in a column is counted in the container's time zone. To have days turn over at your local midnight, add it to `docker run`, for example `-e TZ=Asia/Taipei`.

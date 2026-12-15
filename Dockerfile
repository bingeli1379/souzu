# The engine with the board, the built-in plugins, and the claude and codex CLIs for the agents.
# The instance's state, and the plugins `souzu plugin add` installs, live in the /data volume; see
# docker/compose.yaml.

# Builds on the machine's own platform: the toolchain crashes under the emulation that builds the
# other architecture, and the tarballs it packs are the same on every platform (D191).
FROM --platform=$BUILDPLATFORM node:24.22.0-bookworm-slim AS build
RUN corepack enable
WORKDIR /src
COPY . .
# The workspace's prepare script installs git hooks, which a build context has no repo for.
RUN pnpm install --frozen-lockfile --ignore-scripts \
  && pnpm build \
  && node scripts/pack-cli.ts /opt/souzu --no-install

# Installs on the image's platform, so a dependency with a per-platform build gets the right one.
FROM node:24.22.0-bookworm-slim AS install
COPY --from=build /opt/souzu /opt/souzu
RUN cd /opt/souzu \
  && npm install --omit=dev --no-audit --no-fund \
  && rm -rf tarballs

FROM node:24.22.0-bookworm-slim
# Links the image to its repository when it is pushed to ghcr.io.
LABEL org.opencontainers.image.source=https://github.com/bingeli1379/souzu
# Agents clone, branch and push in their workspaces.
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates openssh-client \
  && rm -rf /var/lib/apt/lists/*
RUN npm install -g --no-audit --no-fund @anthropic-ai/claude-code@2.1.323 @openai/codex@0.169.0 \
  && npm cache clean --force
COPY --from=install /opt/souzu /opt/souzu
RUN ln -s /opt/souzu/node_modules/.bin/souzu /usr/local/bin/souzu \
  && mkdir -p /data \
  && chown node:node /data
USER node
ENV SOUZU_DATA_DIR=/data
WORKDIR /data
VOLUME /data
EXPOSE 8787
# --host listens on every address without sign-in, for a port published on the host's loopback
# only (D90). Behind a proxy with sign-in, run `souzu start` with a config instead (D170).
CMD ["souzu", "start", "--host"]

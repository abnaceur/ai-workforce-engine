FROM node:22.18.0-bookworm-slim@sha256:752ea8a2f758c34002a0461bd9f1cee4f9a3c36d48494586f60ffce1fc708e0e

ARG CODEX_VERSION=0.147.0
ARG WORKSTATION_VERSION=0.1.0

LABEL org.opencontainers.image.title="1122 Worker Workstation" \
      org.opencontainers.image.description="Dedicated execution environment for an 1122 AI worker" \
      org.opencontainers.image.version="${WORKSTATION_VERSION}" \
      org.opencontainers.image.source="https://github.com/abnaceur/1122-ai-workforce-engine" \
      ai.1122.workstation.contract="1"

ENV DEBIAN_FRONTEND=noninteractive \
    HOME=/home/worker \
    WORKSPACE=/workspace \
    CHROME_BIN=/usr/bin/chromium \
    PLAYWRIGHT_BROWSERS_PATH=0 \
    DISPLAY=:1122 \
    WORKSTATION_SCREEN_WIDTH=1280 \
    WORKSTATION_SCREEN_HEIGHT=720 \
    NPM_CONFIG_UPDATE_NOTIFIER=false

RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
      bash \
      ca-certificates \
      chromium \
      ffmpeg \
      git \
      tini \
      xvfb \
    && npm install --global "@openai/codex@${CODEX_VERSION}" \
    && npm cache clean --force \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --gid 1122 worker \
    && useradd --uid 1122 --gid 1122 --create-home --home-dir /home/worker --shell /bin/bash worker \
    && chown worker:worker /home/worker \
    && chmod 0700 /home/worker \
    && install --directory --owner worker --group worker --mode 0700 /workspace \
    && install --directory --owner worker --group worker --mode 0700 /home/worker/.codex

ENV WORKSPACE_DIRECTORIES=inbox:current:output:archive

COPY workstation-entrypoint.sh /usr/local/bin/1122-workstation-entrypoint
COPY workstation-healthcheck.sh /usr/local/bin/1122-workstation-healthcheck

RUN chmod 0555 \
      /usr/local/bin/1122-workstation-entrypoint \
      /usr/local/bin/1122-workstation-healthcheck

USER worker:worker
WORKDIR /workspace
VOLUME ["/workspace"]

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/1122-workstation-entrypoint"]
CMD ["sleep", "infinity"]

HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=3 \
  CMD ["/usr/local/bin/1122-workstation-healthcheck"]

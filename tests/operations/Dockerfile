# Isolated Linux test controller only; never deployed with Harnois.
FROM node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 jq bzip2 curl ca-certificates git util-linux openssh-client openssh-server \
    docker-cli docker-compose shellcheck \
    && rm -rf /var/lib/apt/lists/*
COPY ops/install-restic.sh /usr/local/bin/install-restic
RUN bash /usr/local/bin/install-restic
WORKDIR /workspace

# Archive hashes come from the GPG-verified Node release manifest.
# Signer and reproducible verification: docs/NODE-PROVENANCE.md.
FROM --platform=$BUILDPLATFORM node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4 AS node-verifier
ARG TARGETARCH
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl xz-utils \
    && rm -rf /var/lib/apt/lists/*
RUN set -eu; \
    case "$TARGETARCH" in \
      amd64) arch=x64; checksum=4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb ;; \
      arm64) arch=arm64; checksum=6e51a2ada00f0011cc266f65d98922b403d7ad88f809ca2aa615a5fe1ce6e86c ;; \
      ppc64le) arch=ppc64le; checksum=c4b446699171f64763304a0bc6fb972b0fb4acb1de5358e52b4c52a95883593a ;; \
      s390x) arch=s390x; checksum=b5dbeb563ffb81946478fd765ae92efc21117e410e4e9b7d966bf59b00cee55d ;; \
      *) echo "Unsupported Node architecture: $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    curl --fail --show-error --silent --location --proto '=https' --tlsv1.2 --retry 3 \
      --output /tmp/node.tar.xz "https://nodejs.org/dist/v24.22.3/node-v24.22.3-linux-$arch.tar.xz"; \
    printf '%s  %s\n' "$checksum" /tmp/node.tar.xz | sha256sum --check --strict; \
    mkdir /verified; \
    tar -xJf /tmp/node.tar.xz -C /verified --strip-components=2 "node-v24.22.3-linux-$arch/bin/node"; \
    test -x /verified/node

FROM node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4 AS base
# Compare without persisting an extra binary layer in the tooling image.
RUN --mount=type=bind,from=node-verifier,source=/verified/node,target=/tmp/verified-node \
    cmp /usr/local/bin/node /tmp/verified-node
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global npm@11.21.3 --ignore-scripts --no-audit --no-fund \
    && npm cache clean --force
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS dependencies
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund

FROM dependencies AS development
COPY . .
CMD ["npm", "run", "dev", "--", "--hostname", "0.0.0.0"]

FROM dependencies AS builder
COPY . .
RUN npm run build

FROM base AS migrate
ENV NODE_ENV=production
COPY --from=dependencies --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json prisma.config.ts ./
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node tsconfig.json ./
COPY --chown=node:node scripts/invite-admin.ts ./scripts/invite-admin.ts
COPY --chown=node:node scripts/reset-mfa.ts ./scripts/reset-mfa.ts
COPY --chown=node:node scripts/scan-checklist-overdue.ts ./scripts/scan-checklist-overdue.ts
COPY --chown=node:node scripts/run-task.ts scripts/rotate-encryption-key.ts ./scripts/
COPY --chown=node:node scripts/operations.ts scripts/privacy-erasure.ts ./scripts/
COPY --from=builder --chown=node:node /app/src ./src
USER node
ENTRYPOINT ["node", "node_modules/prisma/build/index.js"]
CMD ["migrate", "deploy"]

# The official distroless Node image currently embeds a release younger than
# 14 days. Copy the approved official Node binary onto its Debian 13 C++ base.
# No npm, npx or corepack ever enters a runtime layer.
FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd AS runtime
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
ENV NODE_OPTIONS=--enable-source-maps
COPY --from=node-verifier /verified/node /usr/local/bin/node
COPY --from=builder --chown=65532:65532 /app/.next/standalone ./
USER 65532:65532
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health',{signal:AbortSignal.timeout(2000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "--import", "./.next/worker/log-bootstrap.mjs", "server.js"]

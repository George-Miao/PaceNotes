FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM ghcr.io/motis-project/motis:2.11.4@sha256:594eff881d4319549387563a28dffb2ac48650df5422325a44a6c2f69f79e9b9 AS motis

FROM node:24-bookworm-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl librsvg2-bin fonts-inter fonts-noto-cjk \
    && rm -f /usr/share/ca-certificates/mozilla/emSign_ECC_Root_CA_-_G3.crt \
      /usr/share/ca-certificates/mozilla/Comodo_AAA_Services_root.crt \
    && update-ca-certificates --fresh \
    && install -d -o node -g node -m 0700 /var/lib/pacenotes \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_OPTIONS=--use-openssl-ca
ENV SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt
ENV SSL_CERT_DIR=/etc/ssl/certs
ENV NODE_ENV=production
ENV PACENOTES_MEDIA_DIR=/var/lib/pacenotes
WORKDIR /app
COPY --from=build --chown=node:node /app/.output ./.output
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --from=build /app/snapshots ./snapshots
COPY --from=motis /motis /usr/local/bin/motis
ADD --checksum=sha256:324ca3676cf7b59f0edb0fa2d8b4327957e8241c6782fc4bd812804bee30fe4f https://raw.githubusercontent.com/motis-project/motis/v2.11.4/LICENSE /licenses/MOTIS.txt
USER node
VOLUME ["/var/lib/pacenotes"]
EXPOSE 3000
CMD ["node", ".output/start.mjs"]

ARG PNPM_VERSION=12.21.0

FROM node:22-alpine AS base
ARG PNPM_VERSION
RUN apk add --no-cache libc6-compat \
  && npm install --global pnpm@${PNPM_VERSION}
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app

FROM base AS deps
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @v2/db... --store-dir /pnpm/store

FROM deps AS builder
RUN pnpm --filter @v2/db build

FROM node:22-alpine AS runner
RUN apk add --no-cache libc6-compat \
  && addgroup -S -g 1001 nodejs \
  && adduser -S -D -u 1001 -G nodejs -h /home/app app

WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOME=/home/app

COPY --from=builder --chown=app:nodejs /app/packages/db/dist/migrate.js ./packages/db/dist/migrate.js
COPY --from=builder --chown=app:nodejs /app/packages/db/drizzle ./packages/db/drizzle

RUN install -d -o app -g nodejs /home/app

USER app

CMD ["node", "packages/db/dist/migrate.js"]

# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:24.24.0-bookworm-slim
FROM ${NODE_IMAGE} AS toolchain
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit
COPY tsconfig.json ./
COPY apps/ apps/
COPY packages/ packages/
COPY database/ database/
RUN node_modules/.bin/tsc
ARG NBBH_WEB_API=http://api.nbbh.internal:4100
ENV NEXT_TELEMETRY_DISABLED=1 NBBH_WEB_API=$NBBH_WEB_API
RUN npm --prefix apps/admin run build && npm --prefix apps/customer run build
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit
FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 CONTAINER=yes
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
USER node
FROM runtime AS backend
ARG NBBH_RELEASE
ENV NBBH_RELEASE=$NBBH_RELEASE
COPY --from=toolchain /app/dist ./dist
COPY packages/print/fonts/ ./packages/print/fonts/
COPY scripts/compose-env.mjs ./scripts/compose-env.mjs
ENTRYPOINT ["node","--import","./scripts/compose-env.mjs"]
FROM backend AS migrate
COPY scripts/desktop-check.mjs ./scripts/desktop-check.mjs
COPY scripts/count-fixture.mjs ./scripts/count-fixture.mjs
COPY scripts/qa-sale.mjs ./scripts/qa-sale.mjs
COPY packages/api-client/index.ts ./packages/api-client/index.ts
COPY database/ database/
USER root
RUN mkdir -p .local/local && chown -R node:node .local
USER node
CMD ["database/run.mjs"]
FROM backend AS report
COPY database/target.mjs ./database/target.mjs
COPY database/shop-hosts.mjs ./database/shop-hosts.mjs
COPY scripts/maintenance.mjs ./scripts/maintenance.mjs
COPY scripts/reconcile.mjs scripts/cutover.mjs scripts/recovery-controls.mjs scripts/family-control.mjs ./scripts/
CMD ["scripts/reconcile.mjs"]
FROM backend AS invites
COPY database/target.mjs database/shop-hosts.mjs ./database/
COPY scripts/staff-invites.mjs scripts/invitation-delivery.mjs scripts/ses-transport.mjs ./scripts/
CMD ["scripts/staff-invites.mjs"]

FROM backend AS worker
CMD ["dist/apps/worker/main.js"]
FROM backend AS api
EXPOSE 4100
CMD ["dist/apps/api/main.js"]
FROM runtime AS customer
COPY --from=toolchain /app/apps/customer/ apps/customer/
EXPOSE 4102
CMD ["node","node_modules/next/dist/bin/next","start","apps/customer","--port","4102","--hostname","0.0.0.0"]
FROM runtime AS admin
COPY --from=toolchain /app/apps/admin/ apps/admin/
EXPOSE 4101
CMD ["node","node_modules/next/dist/bin/next","start","apps/admin","--port","4101","--hostname","0.0.0.0"]

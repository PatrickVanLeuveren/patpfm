# One image: the API serves the built web app.
FROM node:26-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@12.28.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/
COPY apps/web/package.json apps/web/
COPY packages/api-contract/package.json packages/api-contract/
RUN pnpm install --frozen-lockfile
COPY packages/api-contract packages/api-contract
COPY apps/backend apps/backend
COPY apps/web apps/web
RUN pnpm --filter @patpfm/web build && pnpm --filter @patpfm/backend build
RUN pnpm --filter @patpfm/backend deploy --prod /out

FROM node:26-alpine
ENV NODE_ENV=production PORT=3000 WEB_DIR=/app/web SCHEMA_FILE=/app/db/schema.sql
WORKDIR /app
COPY --from=build /out/node_modules node_modules
COPY --from=build /out/package.json .
COPY --from=build /app/apps/backend/dist dist
COPY --from=build /app/apps/backend/db db
COPY --from=build /app/apps/backend/bpmn bpmn
COPY --from=build /app/apps/web/dist web
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
CMD ["node", "dist/index.js"]

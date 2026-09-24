# Container image for the NooDL API and worker.
# Not yet built or run: the development machine has no container runtime.
# Build from the repository root:
#   docker build -f deploy/api.Dockerfile -t noodl-api .
# Run the API:     docker run --env-file prod.env -p 4000:4000 noodl-api
# Run the worker:  docker run --env-file prod.env noodl-api node apps/api/dist/worker.js

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY packages/design/package.json packages/design/
COPY packages/api-client/package.json packages/api-client/
COPY apps/api/package.json apps/api/
# Only the API and its workspace dependencies are installed.
RUN npm ci --workspace @noodl/api --include-workspace-root --ignore-scripts \
  && npm rebuild sharp @node-rs/argon2
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build -w @noodl/shared && npm run build -w @noodl/api \
  && npm prune --omit=dev --workspace @noodl/api --include-workspace-root

FROM node:24-bookworm-slim
ENV NODE_ENV=production APP_ENV=production HOST=0.0.0.0 PORT=4000
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages/shared/package.json packages/shared/
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/package.json apps/api/
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/drizzle apps/api/drizzle
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4000/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/dist/server.js"]

# Container image for the NooDL API and worker.
# Not yet built as an image: the development machine has no container runtime.
# The same steps (scripts/bundle.sh, native install, start) were run and smoke-tested outside a container.
# Build from the repository root:
#   docker build -f deploy/api.Dockerfile -t noodl-api .
# Run the API:     docker run --env-file prod.env -p 4000:4000 noodl-api
# Run the worker:  docker run --env-file prod.env noodl-api node dist/worker.js

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY . .
RUN npm ci --ignore-scripts && npm run build -w @noodl/shared && apps/api/scripts/bundle.sh /bundle

FROM node:24-bookworm-slim
ENV NODE_ENV=production APP_ENV=production HOST=0.0.0.0 PORT=4000 MIGRATIONS_DIR=/app/drizzle
WORKDIR /app
COPY --from=build /bundle/ ./
# Only the native and WebAssembly packages the bundle leaves external (about 45 MB).
RUN npm install --omit=dev && npm cache clean --force
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4000/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]

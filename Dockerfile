FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=3000
COPY package.json package-lock.json ./
# tsx is a runtime dependency: the TypeScript server runs directly, no separate server build step.
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY tsconfig.json ./
COPY --from=build /app/dist/web ./dist/web
# Mount a persistent volume at /data in Coolify, otherwise SQLite state is lost on redeploy.
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://localhost:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Direct node invocation so SIGTERM reaches main.ts and graceful shutdown runs.
CMD ["node", "--enable-source-maps", "--import", "tsx", "src/server/main.ts"]

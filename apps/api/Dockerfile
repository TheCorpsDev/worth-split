FROM node:24-alpine AS build
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci
COPY apps/api apps/api
RUN npm run build -w @worth-split/api

FROM node:24-alpine AS runtime
# L'immagine di base esce meno spesso delle correzioni dei suoi pacchetti.
RUN apk upgrade --no-cache
WORKDIR /workspace
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
# npm serve solo a installare: le sue dipendenze interne hanno falle note e in
# esecuzione si usa soltanto node.
RUN npm ci --omit=dev --workspace @worth-split/api \
  && npm cache clean --force \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY --from=build /workspace/apps/api/dist apps/api/dist
COPY --from=build /workspace/apps/api/src/db/migrations apps/api/dist/db/migrations
# In fondo: cambia a ogni commit e non deve invalidare i livelli precedenti.
ARG APP_REVISION
ENV APP_REVISION=$APP_REVISION
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then((response) => { if (!response.ok) process.exit(1); }).catch(() => process.exit(1))"]
CMD ["node", "apps/api/dist/server.js"]

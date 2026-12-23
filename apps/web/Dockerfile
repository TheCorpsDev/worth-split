FROM node:24-alpine AS build
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci
COPY apps/web apps/web
ARG APP_REVISION
ENV VITE_APP_REVISION=$APP_REVISION
RUN npm run build -w @worth-split/web

# Ramo stabile di nginx (numero pari): riceve ancora le correzioni di sicurezza.
FROM nginx:1.30-alpine
# L'immagine di base esce meno spesso delle correzioni dei suoi pacchetti.
RUN apk upgrade --no-cache
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY apps/web/security-headers.conf apps/web/api-proxy.conf /etc/nginx/snippets/
COPY --from=build /workspace/apps/web/dist /usr/share/nginx/html
RUN chmod -R a+rX /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1/healthz || exit 1

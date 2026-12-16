# syntax=docker/dockerfile:1
# Builds the dashboard (Vite + PWA) and serves it with nginx, which also proxies /api to the api service.
FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @tt/web --include-workspace-root
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY assets/mascot assets/mascot
COPY apps/web apps/web
# Only VITE_* values end up in the bundle; this one is public (the bot's @username).
ARG VITE_TELEGRAM_BOT_USERNAME=""
ENV VITE_TELEGRAM_BOT_USERNAME=$VITE_TELEGRAM_BOT_USERNAME
RUN npm run build -w @tt/web

FROM nginx:1.27-alpine
# /etc/nginx/templates/*.template are rendered with envsubst into conf.d at container start.
COPY docker/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY docker/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 80 443

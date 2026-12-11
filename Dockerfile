# Exit Alarm — Docker images for the VPS deploy.
# One build stage produces the API, worker and web app; three small targets
# run them. The shared Caddy proxy on the VPS (deploy-proxy-1) terminates TLS
# and routes exitalarm.govmind.xyz to the web container; nothing here binds
# ports 80/443. See docs/DEPLOY-VPS.md.
FROM node:20-alpine AS deps
RUN apk add --no-cache python3 make g++ libusb-dev linux-headers eudev-dev
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/cg/package.json packages/cg/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/telegram/package.json packages/telegram/
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
RUN npm run build

# API: Hono server on $PORT (default 3000). Start: node apps/api/dist/index.js
FROM node:20-alpine AS api
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json /app/package-lock.json /app/tsconfig.base.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps ./apps
COPY --from=build /app/packages ./packages
USER node
CMD ["node", "apps/api/dist/index.js"]

# Worker: CoinGecko watcher + Telegram polling. Same image contents as api.
FROM node:20-alpine AS worker
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json /app/package-lock.json /app/tsconfig.base.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps ./apps
COPY --from=build /app/packages ./packages
USER node
CMD ["node", "apps/worker/dist/index.js"]

# Web: built Vite SPA served by nginx; /api/* proxies to the api service.
FROM nginx:alpine AS web
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80

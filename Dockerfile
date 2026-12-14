# NexLock: one container that runs the API and serves the web app.
# Used by Railway (see railway.json and docs/deployment.md); works with any Docker host.

# ---- 1. Build the web app ---------------------------------------------------
FROM node:22-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# The app calls the API on its own address. Railway passes service variables
# with these names in at build time; the anchor ones are optional.
ARG VITE_ANCHOR_RPC_URL
ARG VITE_ANCHOR_CONTRACT_ADDRESS
ARG VITE_ANCHOR_CHAIN_ID
ARG VITE_ANCHOR_EXPLORER_TX_URL
ENV VITE_API_URL=/api
RUN npm run build

# ---- 2. Build the API -------------------------------------------------------
FROM node:22-slim AS backend
# openssl for Prisma; python3/make/g++ only in case argon2 has no prebuilt binary
RUN apt-get update && apt-get install -y --no-install-recommends openssl python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/prisma ./prisma
RUN npx prisma generate
COPY backend/tsconfig.json ./
COPY backend/src ./src
# Drop build-only tools; the Prisma CLI stays (it is a dependency) for migrations
RUN npm run build && npm prune --omit=dev && npx prisma generate

# ---- 3. Run -----------------------------------------------------------------
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    FRONTEND_DIST=/app/frontend/dist
WORKDIR /app/backend
COPY --from=backend /app/backend/node_modules ./node_modules
COPY --from=backend /app/backend/dist ./dist
COPY --from=backend /app/backend/prisma ./prisma
COPY --from=backend /app/backend/package.json ./
COPY --from=frontend /app/frontend/dist /app/frontend/dist
COPY backend/scripts/start.sh ./start.sh
USER node
# Check settings, apply any new database migrations, then start. Railway sets PORT.
CMD ["sh", "./start.sh"]

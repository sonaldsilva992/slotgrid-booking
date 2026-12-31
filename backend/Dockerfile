FROM node:20-alpine AS builder
WORKDIR /app

COPY backend/package*.json ./
RUN npm install

COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY backend/package*.json ./
RUN npm install --omit=dev

COPY --from=builder /app/dist ./dist
COPY database ./database

EXPOSE 4000
CMD ["sh", "-c", "node dist/db/migrate.js && ( [ \"$AUTO_SEED\" = \"true\" ] && node dist/db/seed.js || true ) && node dist/server.js"]

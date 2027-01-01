# The tools image also runs the migrations and the seed commands, so it keeps the source and tsx.
FROM node:22-bookworm-slim AS tools
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run web:build && rm -rf frontend/.next/cache
USER node

FROM tools AS production
USER root
RUN npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:22-bookworm-slim AS app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=production /app/package.json ./
COPY --from=production /app/node_modules ./node_modules
COPY --from=production /app/frontend/next.config.mjs ./frontend/
COPY --from=production /app/frontend/public ./frontend/public
COPY --from=production --chown=node:node /app/frontend/.next ./frontend/.next
USER node
EXPOSE 3097
CMD ["node", "node_modules/next/dist/bin/next", "start", "frontend", "-H", "0.0.0.0", "-p", "3097"]

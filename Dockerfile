# LuxAlgo-AI Unified Super-App — Production Multi-Stage Image
FROM node:22-slim AS builder

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@11.0.8 --activate

WORKDIR /app
COPY . .

RUN pnpm install --frozen-lockfile || pnpm install
RUN pnpm build

FROM node:22-slim AS runtime

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4000
ENV LUXALGO_AI_DATA_DIR=/app/data

WORKDIR /app
COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/terminal ./apps/terminal
COPY --from=builder /app/repos ./repos
COPY --from=builder /app/strategies ./strategies

RUN mkdir -p /app/data
VOLUME ["/app/data"]
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["./node_modules/.bin/tsx", "apps/terminal/server/index.ts", "--prod"]

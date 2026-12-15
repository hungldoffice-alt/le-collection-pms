# Một Dockerfile cho cả monorepo; chọn ứng dụng bằng target: api, web, mcp, site (website lecollection.vn).
#   docker build -f deploy/Dockerfile --target api -t lcpms-api .
FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tzdata && rm -rf /var/lib/apt/lists/*
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /app

# ---- cài thư viện (tận dụng cache khi chỉ đổi mã nguồn)
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json turbo.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mcp/package.json apps/mcp/
COPY apps/site/package.json apps/site/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

# ---- build toàn bộ
FROM deps AS build
COPY . .
# Trình duyệt gọi API cùng tên miền qua Caddy (/api, /socket.io); máy chủ Next.js gọi http://api:4000/api
ENV NEXT_PUBLIC_API_URL=/api
# Website: địa chỉ PMS công khai cho nút đặt phòng (/book) và app khách; gắn vào bản build
ARG SITE_PMS_URL=https://pms.lecollection.vn
ENV NEXT_PUBLIC_PMS_URL=$SITE_PMS_URL
RUN pnpm --filter @lc/db generate && pnpm build

# ---- ảnh chạy: giữ nguyên workspace đã build (cần prisma CLI để chạy migrate)
FROM base AS runtime
ENV NODE_ENV=production TZ=Asia/Ho_Chi_Minh
COPY --from=build --chown=node:node /app /app
USER node

FROM runtime AS api
WORKDIR /app/apps/api
EXPOSE 4000
CMD ["node", "dist/main.js"]

FROM runtime AS web
WORKDIR /app/apps/web
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "-p", "3000", "-H", "0.0.0.0"]

FROM runtime AS mcp
WORKDIR /app/apps/mcp
EXPOSE 4100
CMD ["node", "dist/index.js"]

# Website lecollection.vn + app khách (Next.js + Payload CMS). Lệnh migrate: node_modules/.bin/payload migrate
FROM runtime AS site
WORKDIR /app/apps/site
EXPOSE 3100
CMD ["node_modules/.bin/next", "start", "-p", "3100", "-H", "0.0.0.0"]

# PrintFast CMS — one image for the API, the admin portal (/admin) and the
# server-rendered blog (/blog). Build context is the REPO ROOT:
#   docker build -f cms/Dockerfile .
FROM node:22-alpine AS build

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

WORKDIR /repo

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages/common/package.json packages/common/
COPY main-website/package.json main-website/
COPY shop-website/package.json shop-website/
COPY roas/client/package.json roas/client/
COPY roas/server/package.json roas/server/
COPY cms/server/package.json cms/server/
COPY cms/admin/package.json cms/admin/
COPY cms/blog/package.json cms/blog/
RUN pnpm install --frozen-lockfile \
      --filter @print-fast/cms-server... \
      --filter @print-fast/cms-admin... \
      --filter @print-fast/cms-blog...

COPY . .

# The blog renders the shared header/footer, whose cross-site links are baked in.
ARG PUBLIC_MAIN_SITE_URL
ARG PUBLIC_SHOP_SITE_URL
ARG PUBLIC_ROAS_APP_URL
ARG PUBLIC_ROAS_API_URL
ENV PUBLIC_MAIN_SITE_URL=${PUBLIC_MAIN_SITE_URL}
ENV PUBLIC_SHOP_SITE_URL=${PUBLIC_SHOP_SITE_URL}
ENV PUBLIC_ROAS_APP_URL=${PUBLIC_ROAS_APP_URL}
ENV PUBLIC_ROAS_API_URL=${PUBLIC_ROAS_API_URL}

RUN pnpm --filter @print-fast/cms-admin build \
 && pnpm --filter @print-fast/cms-blog build \
 && pnpm --filter @print-fast/cms-server build

# Flat production node_modules for the server (the blog bundle is self-contained).
RUN pnpm --filter @print-fast/cms-server deploy --prod --legacy \
      --config.node-linker=hoisted /out

# ---- Runtime ----
FROM node:22-alpine AS runtime

LABEL com.exyconn.print-fast.app="cms"

WORKDIR /app

COPY --from=build /out/node_modules ./server/node_modules
COPY --from=build /out/package.json ./server/package.json
COPY --from=build /repo/cms/server/dist ./server/dist
COPY --from=build /repo/cms/admin/dist ./admin/dist
COPY --from=build /repo/cms/blog/dist ./blog/dist

# Uploaded images live here — a named volume in production (pf-cms-uploads).
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads

ENV NODE_ENV=production \
    CMS_PORT=9004 \
    CMS_UPLOADS_DIR=/app/uploads \
    CMS_ADMIN_DIST=/app/admin/dist \
    CMS_BLOG_DIST=/app/blog/dist \
    CMS_API_URL=http://127.0.0.1:9004

EXPOSE 9004

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:9004/api/cms/health >/dev/null || exit 1

WORKDIR /app/server
CMD ["node", "dist/index.js"]

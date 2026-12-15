import { fileURLToPath } from 'node:url';
import { defineConfig, passthroughImageService } from 'astro/config';
import node from '@astrojs/node';
import tailwind from '@astrojs/tailwind';
import react from '@astrojs/react';
import { commonAliases } from '../../packages/common/src/aliases.mjs';

// The blog lives on the marketing origin (print-fast.com/blog), so shared
// header/footer links stay relative exactly as they do on the marketing site.
process.env.PUBLIC_SITE_ID = 'main';

const workspaceRoot = fileURLToPath(new URL('../..', import.meta.url));
const isBuild = process.argv.includes('build');
const SITE_URL =process.env.PUBLIC_MAIN_SITE_URL || 'https://print-fast.com';

// Server-rendered on every request: posts come straight from the CMS, so a
// publish in /admin is live immediately — no rebuild, no deploy.
//
// `middleware` mode: the CMS Express server mounts this handler, so the blog,
// the admin portal and the API ship as one container.
export default defineConfig({
  site: SITE_URL,
  base: '/blog',
  trailingSlash: 'ignore',
  output: 'server',
  adapter: node({ mode: 'middleware' }),
  integrations: [tailwind({ applyBaseStyles: false }), react()],
  image: { service: passthroughImageService() },
  server: { port: Number(process.env.CMS_BLOG_PORT || 9006), host: true },
  build: { inlineStylesheets: 'auto' },
  compressHTML: true,
  vite: {
    envDir: workspaceRoot,
    resolve: { alias: commonAliases },
    server: { fs: { allow: [workspaceRoot] } },
    // Bundle every dependency into the server entry, so the runtime image needs
    // no node_modules for the blog at all. Build only: in `astro dev` Vite's
    // module runner cannot evaluate CommonJS deps inlined this way and every
    // route fails with "module is not defined".
    ssr: isBuild ? { noExternal: true } : {},
  },
});

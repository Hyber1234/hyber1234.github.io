// @ts-check
import { defineConfig } from 'astro/config';

import preact from '@astrojs/preact';
import { faststartDir } from './scripts/faststart.mjs';
import { buildSize } from './scripts/build-size.mjs';

// https://astro.build/config
export default defineConfig({
  site: 'https://hyber1234.github.io',
  devToolbar: { enabled: false },
  // the placeholder projects were replaced (Dec 2026): old links land on the project that took their place
  redirects: {
    '/projects/lumen-studio': '/projects/gang-exposed/',
    '/projects/pulse-banking': '/projects/fulfilled/',
    '/projects/northwind': '/projects/hypetally/',
    '/projects/atlas-travel': '/projects/rudescore/',
    '/projects/kite-analytics': '/projects/cs2dle/',
    '/projects/grain-and-co': '/projects/appy/',
  },
  integrations: [preact(), {
    name: 'mp4-faststart',
    hooks: { 'astro:build:done': ({ dir, logger }) => { logger.info(`${faststartDir(dir)} videos re-indexed to start at once`); } },
  }, {
    // read by the CMS storage page
    name: 'build-size',
    hooks: { 'astro:build:done': ({ dir, logger }) => { logger.info(`site size ${(buildSize(dir) / 1048576).toFixed(0)} MB`); } },
  }],
});
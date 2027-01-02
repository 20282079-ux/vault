import { defineConfig } from 'vite';

// The preview hostnames are supplied by the environment at run time so no
// machine-specific hostname is committed. A comma-separated list lets the
// sandbox's own preview and the chat's persistent preview both answer.
const previewHosts = (process.env.PREVIEW_HOST ?? '')
  .split(',')
  .map((h) => h.trim())
  .filter(Boolean);

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: previewHosts,
  },
  base: './',
  build: {
    target: 'es2020',
  },
});

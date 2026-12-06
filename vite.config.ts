import { defineConfig } from 'vite';

// The preview hostname is supplied by the environment at run time so no
// machine-specific hostname is committed.
const previewHost = process.env.PREVIEW_HOST;

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: previewHost ? [previewHost] : [],
  },
  build: {
    target: 'es2020',
  },
});

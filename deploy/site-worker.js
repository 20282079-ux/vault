// Freebuff Sites entry point for VAULTR: the built assets are the whole app.
// Routing and the single-page fallback are owned by the deployment manifest
// (`spa: true`), so the Worker only serves env.ASSETS.
export default {
  fetch: (request, env) => env.ASSETS.fetch(request),
};

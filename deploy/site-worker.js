// Freebuff Sites entry point for VAULTR: the built assets are the whole app.
// The app is a single page with no client routing, so the manifest has no SPA
// fallback (`spa: false`): a missing asset must 404 instead of returning
// index.html, which a browser rejects as a module script (a stale tab used to
// break that way across a deploy).
export default {
  fetch: (request, env) => env.ASSETS.fetch(request),
};

# 0007. Progressive Web App Offline Caching, Updates, and Install UX

Date: 2026-12-22

## Status

Accepted

## Context

`vestitel` runs 100% locally in the browser and deploys as a static Vite site to GitHub Pages under a dynamic subpath (`--base="${BASE_PATH}/"`). Its offline footprint is split across:

- App shell (HTML, JS, CSS, worker, icons): ~0.5 MB
- ONNX Runtime WASM binary (`ort-wasm-*.wasm`): ~15 MB
- Core voice model & G2P dictionaries (`public/bgmtts/`): ~12.6 MB
- Neural stress model (`public/bgmtts/stress/`): ~18 MB

Precaching all ~46 MB during Service Worker install would slow initial installation, double-download startup assets, and exceed Workbox's default precache size limit. Updates must also avoid interrupting active editing, synthesis, or playback, and the calm editorial UI should stay free of persistent offline badges or cache controls.

## Decision

1. **Tooling (`vite.config.ts`):** Use `vite-plugin-pwa` with Workbox `generateSW`, `registerType: 'prompt'`, and `injectRegister: false` (explicitly registered via `src/hooks/usePwa.ts`). Do **not** inject `COOP`/`COEP` headers in the Service Worker; GitHub Pages stays single-threaded WASM as before to keep the SW simple and predictable.
2. **Split caching strategy (`vite.config.ts`):**
   - **Precache:** Only the small app shell and icons (`**/*.{js,css,html,svg,png}` excluding `bgmtts/**` and `**/*.wasm`), with `cleanupOutdatedCaches: true`.
   - **Runtime `CacheFirst` caches (`statuses: [0, 200]`):**
     - `vestitel-wasm-v1` for content-hashed same-origin `ort-wasm-*.wasm` (`maxEntries: 4` so old hashes are evicted).
     - `vestitel-bgmtts-v1` for same-origin `/bgmtts/**` models and dictionaries (unhashed filenames; bump the cache name when replacing model files in-place).
3. **Subpath-safe manifest & icons (`public/icons/`, `vite.config.ts`, `index.html`):** Keep `id`, `start_url`, `scope`, and icon paths relative (`./`, `icons/...`) so deployments under `/<repo>/` remain installable and scoped properly. Generate static PNG icons (`192×192`, `512×512`, `512×512` maskable, `180×180` Apple touch icon) and `favicon.svg` from the existing verdigris-teal 4-bar waveform mark, wire the PNG icons into `MediaMetadata.artwork`, and keep `<meta name="theme-color">` synced to `--color-bg` (`#faf8f4` light / `#111314` dark) across Auto / Light / Dark modes.
4. **Update & install UX (`src/hooks/usePwa.ts`, `src/App.tsx`, `src/components/StudioHeader/`):**
   - Surface available updates via a slim, non-dismissible static banner rendered below `StudioHeader` (`"Налична е нова версия."` + `"Обнови"` button calling `updateServiceWorker(true)`), rather than a dismissible toast, so installed standalone PWA users (who have no browser reload button) are never stranded with a waiting Service Worker.
   - Surface installation only when `beforeinstallprompt` fires as a conditional `"Инсталирай приложението"` button inside the existing `"Изглед"` popover, keeping the header bar uncluttered.
   - Surface device-offline state (`navigator.onLine` / `online` / `offline` events) with a transient auto-dismissing info toast (`"Няма интернет връзка — работите офлайн."`) paired with a subtle amber studio indicator in `StudioHeader` (a cutout LED dot on the app logo corner and a `2px` header bottom hairline, adding zero layout space).
5. **Scope boundary:** Keep this change strictly to core PWA (manifest, icons, offline caching, static update banner, and install action). Web Share Target, File Handling, and draft text persistence remain out of scope for now.

## Consequences

- **Easier:** Fast SW installation with zero double-downloading; full offline playback once the SW controls the page and models have loaded; safe non-interrupting updates; clean lock-screen artwork via `MediaMetadata.artwork`; works identically at `/` and `/<repo>/`.
- **Harder:** On a brand-new user's very first page load (without forced `skipWaiting`), `loadEngine()` runs in parallel with SW registration, so the runtime Workbox caches populate once the SW controls the page (on the next load/reload) rather than during the initial uncontrolled visit; replacing unhashed files inside `public/bgmtts/` requires bumping `vestitel-bgmtts-v1` in `vite.config.ts`.

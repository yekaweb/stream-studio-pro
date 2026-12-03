# ADR-001: Modular MV3 Architecture, IndexedDB Buffer & Hardened Bridge

- **Status**: Accepted
- **Date**: 2026-12-02

## Context
The initial v2.0.0 prototype bundled all recording, compositing, audio mixing, UI rendering, and network interception into monolithic IIFE files (up to 1,703 lines), stored 48 MB Base64 video preview buffers in volatile Service Worker RAM without eviction, broadcast 1 Hz progress messages to every open browser tab, used wildcard `postMessage('*')` without session authentication, and had 65 empty `catch` blocks and zero automated tests.

## Decisions
1. **Build Pipeline**: Introduce `esbuild` (dev-only) compiling clean ES modules from `src/` into MV3-compliant IIFE bundles under `extension/`. Zero runtime dependencies.
2. **MV3 State & Memory Safety**:
   - Store active recording metadata and pending download folder routes in `chrome.storage.session` (hydrated on worker wake-up) so Service Worker suspension never drops state.
   - Move preview video buffers out of Service Worker RAM into **IndexedDB** (`StreamStudioPreviewDB`) with automatic TTL eviction (max 3 recent sessions, 30-minute expiry), eliminating OOM crashes.
   - Target `LIVE_STATUS_BROADCAST` exclusively to open `manager/live_manager.html` tabs instead of every browser tab.
3. **Hardened MAIN <-> ISOLATED Bridge**:
   - Restrict `window.postMessage` to `window.location.origin` instead of `'*'`.
   - Exchange a per-page cryptographic session nonce via a `data-ssp-nonce` attribute on `document.documentElement` (removed after handshake) so arbitrary page scripts cannot forge recording commands.
4. **Input & URL Validation**:
   - Validate all `DOWNLOAD_MEDIA_DIRECT` URLs and preview `href` links to strictly allow `https:` (or `blob:` where applicable), and reject `..` path traversal segments in folder/file names.
5. **Bounded In-Memory Vault**:
   - Replace unbounded Maps in the social media vault with an `LruMap` (cap: 300 posts, 100 story trays, 500 story items).
6. **Observability & Testing**:
   - Replace silent `catch (_) {}` blocks and raw `console.log` calls with a lightweight structured `createLogger(scope)` utility.
   - Add automated unit tests under `tests/` using Node's native `node:test`.

const LOG_RING = [];
const MAX_RING = 120;

function record(level, scope, message, detail) {
  const entry = {
    ts: Date.now(),
    level,
    scope,
    message: String(message || ''),
    detail: detail instanceof Error ? detail.message : detail
  };
  LOG_RING.push(entry);
  if (LOG_RING.length > MAX_RING) LOG_RING.shift();
  return entry;
}

export function createLogger(scope) {
  return {
    debug(message, detail) {
      record('debug', scope, message, detail);
    },
    info(message, detail) {
      record('info', scope, message, detail);
    },
    warn(message, detail) {
      record('warn', scope, message, detail);
      if (typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn(`[StreamStudio:${scope}] ${message}`, detail ?? '');
      }
    },
    error(message, detail) {
      record('error', scope, message, detail);
      if (typeof console !== 'undefined' && typeof console.error === 'function') {
        console.error(`[StreamStudio:${scope}] ${message}`, detail ?? '');
      }
    }
  };
}

export function getRecentLogs() {
  return LOG_RING.slice();
}

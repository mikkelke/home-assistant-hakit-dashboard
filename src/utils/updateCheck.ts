declare const __APP_BUILD_VERSION__: string;

const VERSION_POLL_INTERVAL_MS = 60_000;
const VERSION_REQUEST_TIMEOUT_MS = 8_000;

// Guard the requested replacement URL. Lovelace can recreate its iframe from the original URL,
// whose cached index still needs an update even though a previous instance already reloaded.
const RELOAD_GUARD_KEY = 'ha-dashboard:update-reload';
const RELOAD_RETRY_AFTER_MS = 5 * 60_000;
const UPDATE_RELOAD_LOAD_MS = 2 * 60_000;

interface ReloadAttempt {
  version: string;
  at: number;
}

function currentReloadAttempt(): ReloadAttempt | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(RELOAD_GUARD_KEY) ?? 'null') as Partial<ReloadAttempt> | null;
    if (typeof saved?.version !== 'string' || typeof saved.at !== 'number') return null;
    const nonce = new URL(window.location.href).searchParams.get('_v');
    // This also recognizes an attempt recorded by the previous build: it used the same timestamp
    // for the navigation and the storage stamp, except at a millisecond boundary.
    return nonce === String(saved.at) ? { version: saved.version, at: saved.at } : null;
  } catch {
    return null;
  }
}

function reloadedRecentlyFor(version: string): boolean {
  const attempt = currentReloadAttempt();
  if (attempt?.version !== version) return false;
  const elapsed = Date.now() - attempt.at;
  return elapsed >= 0 && elapsed < RELOAD_RETRY_AFTER_MS;
}

/** True for the page an update's reload has just brought up. */
export function loadedByUpdate(): boolean {
  const attempt = currentReloadAttempt();
  if (!attempt) return false;
  const elapsed = Date.now() - attempt.at;
  return elapsed >= 0 && elapsed < UPDATE_RELOAD_LOAD_MS;
}

function reloadFor(version: string): void {
  const at = Date.now();
  const url = new URL(window.location.href);
  url.searchParams.set('_v', String(at));
  try {
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, JSON.stringify({ version, at }));
  } catch {
    // The update can still succeed without session storage.
  }
  window.location.replace(url.toString());
}

function getVersionUrl() {
  return new URL('version.json', window.location.href).toString();
}

async function fetchVersion(signal: AbortSignal): Promise<string | null> {
  try {
    const response = await fetch(getVersionUrl(), {
      cache: 'no-store',
      signal,
      headers: {
        'cache-control': 'no-cache, no-store, max-age=0',
        pragma: 'no-cache',
      },
    });

    if (!response.ok) return null;

    const data = (await response.json()) as { version?: string };
    const version = typeof data.version === 'string' ? data.version.trim() : '';
    return version || null;
  } catch {
    return null;
  }
}

async function checkForUpdate() {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), VERSION_REQUEST_TIMEOUT_MS);

  try {
    const latestVersion = await fetchVersion(controller.signal);
    if (latestVersion && latestVersion !== __APP_BUILD_VERSION__ && !reloadedRecentlyFor(latestVersion)) {
      reloadFor(latestVersion);
    }
  } finally {
    window.clearTimeout(timeoutId);
  }
}

/** A deploy keeps only its own and the previous build's chunks, so a page open across two deploys can no longer load a
 * lazy page. One reload per build brings up the current one; if that did not help, the error goes through as before. */
export function handleStaleChunk(event: Event) {
  const guard = `stale-chunk:${__APP_BUILD_VERSION__}`;
  if (reloadedRecentlyFor(guard)) return;
  event.preventDefault();
  reloadFor(guard);
}

// Lovelace remounts the original URL. A reload with _v refreshes only the nonce URL in the HTTP cache.
export function refreshEntryCache() {
  const entry = new URL(window.location.href);
  if (!entry.pathname.endsWith('/index.html') || !entry.searchParams.has('_v')) return;
  entry.searchParams.delete('_v');
  entry.hash = '';
  void fetch(entry.href, { cache: 'reload', signal: AbortSignal.timeout?.(VERSION_REQUEST_TIMEOUT_MS) }).catch(() => {});
}

export function startUpdateCheck() {
  if (typeof window === 'undefined' || import.meta.env.DEV) return;

  refreshEntryCache();
  let checking = false;
  const run = () => {
    if (checking) return;
    checking = true;
    void checkForUpdate().finally(() => {
      checking = false;
    });
  };

  window.addEventListener('vite:preloadError', handleStaleChunk);
  run();
  window.setInterval(run, VERSION_POLL_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      run();
    }
  });
}

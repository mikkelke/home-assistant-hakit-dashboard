import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleStaleChunk, loadedByUpdate, refreshEntryCache } from '../updateCheck';

const NOW = Date.parse('2026-10-16T08:00:00Z');

/** A window whose sessionStorage holds the update guard as `raw`, or throws when `raw` is an Error. */
function withGuard(raw: string | null | Error, nonce?: number) {
  vi.stubGlobal('window', {
    location: { href: `https://ha.example/local/ha-dashboard/index.html${nonce == null ? '' : `?_v=${nonce}`}` },
    sessionStorage: {
      getItem: () => {
        if (raw instanceof Error) throw raw;
        return raw;
      },
    },
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('loadedByUpdate', () => {
  it('is true for the page an update reload has just brought up', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    withGuard(JSON.stringify({ version: 'abc123', at: NOW - 20_000 }), NOW - 20_000);
    expect(loadedByUpdate()).toBe(true);
  });

  it('is false once the reload is old news', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    withGuard(JSON.stringify({ version: 'abc123', at: NOW - 3 * 60_000 }), NOW - 3 * 60_000);
    expect(loadedByUpdate()).toBe(false);
  });

  it('does not count a recreated iframe with its original URL as the update reload', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    withGuard(JSON.stringify({ version: 'abc123', at: NOW - 20_000 }));
    expect(loadedByUpdate()).toBe(false);
  });

  it('is false with no guard, a broken one, a time in the future, or no storage', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    for (const raw of [
      null,
      'not json',
      '{}',
      JSON.stringify({ at: 'soon' }),
      JSON.stringify({ at: NOW + 60_000 }),
      new Error('blocked'),
    ]) {
      withGuard(raw);
      expect(loadedByUpdate()).toBe(false);
    }
  });
});

describe('handleStaleChunk', () => {
  function staleChunkWindow() {
    const store = new Map<string, string>();
    const originalHref = 'https://ha.example/local/ha-dashboard/index.html?mode=test#energy=bill';
    const location = {
      href: originalHref,
      replace: vi.fn((url: string) => {
        location.href = url;
      }),
    };
    vi.stubGlobal('__APP_BUILD_VERSION__', 'build-1');
    vi.stubGlobal('window', {
      location,
      sessionStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) },
    });
    return {
      replace: location.replace,
      remount: () => {
        location.href = originalHref;
      },
    };
  }

  it('reloads the page once and swallows the error', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { replace } = staleChunkWindow();
    const event = new Event('vite:preloadError', { cancelable: true });
    handleStaleChunk(event);
    expect(event.defaultPrevented).toBe(true);
    expect(replace).toHaveBeenCalledOnce();
    const url = new URL(replace.mock.calls[0][0]);
    expect(url.searchParams.get('_v')).toBe(String(NOW));
    expect(url.searchParams.get('mode')).toBe('test');
    expect(url.hash).toBe('#energy=bill');
  });

  it('lets the error through when the reload did not help', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { replace } = staleChunkWindow();
    handleStaleChunk(new Event('vite:preloadError', { cancelable: true }));
    const again = new Event('vite:preloadError', { cancelable: true });
    handleStaleChunk(again);
    expect(again.defaultPrevented).toBe(false);
    expect(replace).toHaveBeenCalledOnce();
  });

  it('retries a cached index when Lovelace recreates the frame from its original URL', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { replace, remount } = staleChunkWindow();
    handleStaleChunk(new Event('vite:preloadError', { cancelable: true }));
    remount();
    vi.setSystemTime(NOW + 100);
    handleStaleChunk(new Event('vite:preloadError', { cancelable: true }));
    expect(replace).toHaveBeenCalledTimes(2);
  });
});

describe('refreshEntryCache', () => {
  it('refreshes the original iframe URL after an update without changing the open tab', () => {
    const href = 'https://ha.example/local/ha-dashboard/index.html?entry=seed&_v=123#energy=rooms';
    const request = vi.fn().mockResolvedValue(new Response());
    vi.stubGlobal('window', { location: { href } });
    vi.stubGlobal('fetch', request);
    refreshEntryCache();
    expect(request).toHaveBeenCalledWith(
      'https://ha.example/local/ha-dashboard/index.html?entry=seed',
      expect.objectContaining({ cache: 'reload' })
    );
    expect(window.location.href).toBe(href);
  });

  it('skips ordinary opens and tolerates a network change during the refresh', async () => {
    withGuard(null);
    const request = vi.fn().mockRejectedValue(new TypeError('offline'));
    vi.stubGlobal('fetch', request);
    refreshEntryCache();
    expect(request).not.toHaveBeenCalled();
    withGuard(null, NOW);
    refreshEntryCache();
    await Promise.resolve();
    expect(request).toHaveBeenCalledOnce();
  });
});

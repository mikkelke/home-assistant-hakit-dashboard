// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { hapticTick } from '../haptics';

afterEach(() => vi.unstubAllGlobals());

it('requests one brief vibration when running outside the Home Assistant iframe', () => {
  const vibrate = vi.fn();
  vi.stubGlobal('navigator', { ...navigator, vibrate });
  hapticTick();
  expect(vibrate).toHaveBeenCalledExactlyOnceWith(5);
});

// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { hapticTick } from '../haptics';

it('requests one brief vibration when running outside the Home Assistant iframe', () => {
  const vibrate = vi.fn();
  const original = Object.getOwnPropertyDescriptor(navigator, 'vibrate');
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
  try {
    hapticTick();
    expect(vibrate).toHaveBeenCalledExactlyOnceWith(5);
  } finally {
    if (original) Object.defineProperty(navigator, 'vibrate', original);
    else Reflect.deleteProperty(navigator, 'vibrate');
  }
});

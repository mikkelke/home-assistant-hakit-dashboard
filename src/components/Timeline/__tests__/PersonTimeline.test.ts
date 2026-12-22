// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { PersonTimeline, type Passage } from '../PersonTimeline';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@iconify/react', () => ({ Icon: () => null }));

const now = Date.parse('2026-03-29T04:30:00+02:00');
const hour = 3600000;
const arrival: Passage = {
  status: 'confirmed',
  direction: 'entered',
  openedAt: now - hour,
  confirmedAt: now - hour + 45000,
  closedAt: now - hour + 5000,
  wifiAt: now - hour - 5000,
};
const container = document.createElement('div');
let root: Root;
const show = (passages: Passage[], diagnostics: number[] = []) => {
  const person = { id: 'a', name: 'A', passages, diagnostics };
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(PersonTimeline, {
        people: [person, { id: 'b', name: 'B', passages: [] }],
        initialId: 'a',
        snapshot: now,
      })
    )
  );
};
afterEach(() => {
  act(() => root.unmount());
});
const text = (selector: string) => container.querySelector(selector)?.textContent;
const bars = () => Array.from(container.querySelectorAll('[role=listitem]'), e => e.getAttribute('aria-label'));

it('uses the crossing time and elapsed time across the spring clock change without exposing raw readings', () => {
  show([arrival, { openedAt: now - 5 * hour, confirmedAt: now - 5 * hour + 300000, direction: 'left', status: 'confirmed' }]);
  expect(text('section p')).toBe('Since 03:30');
  expect(text('.ph-trip')).toContain('Away for 4 hr 0 min');
  expect(text('.ph-gap')).toBeUndefined();
  expect(text('.ph-trip time')).toBe('03:30');
  expect(container.textContent).not.toMatch(/Wi-Fi|Door opened|Door closed|Confirmed/);
  expect(text('article + article h3')).toContain('Yesterday');
  expect(bars()).toEqual(['Not sure, 19 hr 0 min', 'Away, 4 hr 0 min', 'Home, 1 hr 0 min']);
});

it('carries forward the last known state at the left edge and clears the view when switching people', () => {
  show([{ ...arrival, openedAt: now - 32 * hour, confirmedAt: now - 31 * hour }]);
  expect(bars()).toEqual(['Home, 24 hr 0 min']);
  act(() => container.querySelectorAll('button')[1].click());
  expect(text('h2')).toBe('Not sure');
  expect(text('.ph-trip')).toBeUndefined();
  expect(bars()).toEqual(['Not sure, 24 hr 0 min']);
});

it.each(['pending', 'uncertain', 'confirmed'] as const)('does not present a %s event as certain before confirmation', status => {
  show([
    { ...arrival, status, confirmedAt: now + 1, wifiAt: now + 1000 },
    { ...arrival, openedAt: now + hour },
  ]);
  expect(text('h2')).toBe(status === 'pending' ? 'Checking…' : 'Not sure');
  expect(text('.ph-trip')).toContain('Possible arrival');
  expect(container.textContent).not.toMatch(/Wi-Fi|Confirmed/);
  expect(container.querySelectorAll('.ph-trip')).toHaveLength(1);
});

it('shows a signal gap without inventing a trip or extending the last known state', () => {
  show([arrival, { openedAt: now - 60000, direction: 'unknown', status: 'uncertain', confirmedAt: null }]);
  expect(text('h2')).toBe('Not sure');
  expect(text('section p')).toContain('Last came home 03:30');
  expect(container.querySelectorAll('.ph-trip')).toHaveLength(1);
  expect(text('.ph-trip')).toContain('Came home');
  expect(bars()).toEqual(['Not sure, 23 hr 0 min', 'Home, 59 min', 'Not sure, 1 min']);
});

it('does not claim a duration across an unresolved opening', () => {
  show([
    { ...arrival, openedAt: now - 3 * hour, direction: 'left', confirmedAt: now - 3 * hour + 1000 },
    { openedAt: now - 2 * hour, direction: 'unknown', status: 'uncertain', confirmedAt: null },
    arrival,
  ]);
  expect(text('.ph-trip')).not.toContain('Away for');
  expect(text('h2')).toBe('Home');
});

it('keeps unmatched phone and door readings out of the resident view', () => {
  show([{ ...arrival, source: 'phone', status: 'uncertain', confirmedAt: null }], [now - hour]);
  expect(text('h2')).toBe('Not sure');
  expect(text('article')).toContain('No arrivals or departures recorded');
  expect(text('article')).not.toContain('Came home');
  expect(container.textContent).not.toMatch(/Phone activity|Door activity|Wi-Fi/);
  expect(container.querySelector('details')).toBeNull();
});

it.each([
  ['phone', 'left', 'away', 'Away'],
  ['return', 'entered', 'home', 'Home'],
] as const)('dates a status known only from a %s signal as approximate', (source, direction, current, label) => {
  const signal: Passage = { openedAt: now - hour, direction, status: 'uncertain', source, confirmedAt: null };
  const before: Passage = { ...arrival, openedAt: now - 5 * hour, confirmedAt: now - 4 * hour, direction: 'left' };
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(PersonTimeline, {
        people: [{ id: 'a', name: 'A', passages: [before, signal], current }],
        initialId: 'a',
        snapshot: now,
      })
    )
  );
  expect(text('h2')).toBe(label);
  expect(text('section p')).toBe('Since about 03:30');
});

it('keeps the person selected while loading and never previews a made-up status', () => {
  root = createRoot(container);
  const render = (snapshot?: number, offline = false) =>
    act(() =>
      root.render(
        createElement(PersonTimeline, {
          people: [
            { id: 'a', name: 'A', passages: [] },
            { id: 'b', name: 'B', passages: [arrival] },
          ],
          initialId: 'a',
          snapshot,
          offline,
        })
      )
    );
  render();
  const button = container.querySelectorAll('button')[1];
  act(() => button.click());
  expect(text('h2')).toBeUndefined();
  expect(container.querySelector('[role=status]')).toBeTruthy();
  render(undefined, true);
  expect(text('[role=status]')).toContain('Trying again');
  render(now);
  expect(button.getAttribute('aria-pressed')).toBe('true');
  expect(text('h2')).toBe('Home');
  expect(container.querySelector('[role=status]')).toBeNull();
  render(now, true);
  expect(text('h2')).toBe('Home');
  expect(text('[role=status]')).toContain('last update');
});

it.each(['entered', 'left'] as const)('explains consecutive %s events even across days and hidden phone changes', direction => {
  const earlier = { ...arrival, direction, openedAt: now - 6 * hour, confirmedAt: now - 6 * hour + 5000 };
  show([
    earlier,
    {
      ...arrival,
      source: 'phone',
      direction: direction === 'entered' ? 'left' : 'entered',
      openedAt: now - 2 * hour,
      status: 'uncertain',
      confirmedAt: null,
    },
    { ...arrival, direction },
  ]);
  expect(text('.ph-gap')).toBe(direction === 'entered' ? 'No departure recorded' : 'No arrival recorded');
  expect(container.querySelectorAll('article .ph-trip')).toHaveLength(2);
  expect(container.querySelectorAll('.ph-gap')).toHaveLength(1);
  expect(container.querySelector('article .ph-trip')?.nextElementSibling?.className).toBe('ph-gap');
  expect(text('.ph-trip')).not.toContain(' for ');
});

it.each(['match', 'visitor', 'restart', 'missing', 'return', 'offline'])(
  'shows a qualified departure only with supporting evidence (%s)',
  async scenario => {
    const closed = now - 2 * hour;
    const check = { opened: closed - 300000, closed, disconnected: closed + 260000, area: 'sensor.area', room: 'sensor.room' };
    const point = (seconds: number, s: string) => ({ lu: closed / 1000 + seconds, s });
    const sendMessagePromise = vi.fn(async () => {
      if (scenario === 'offline') throw new Error('offline');
      return {
        'sensor.untracked_visitor': [point(-350, scenario === 'visitor' ? 'possible' : 'none')],
        'sensor.ble_proxy_landing_uptime': [point(-10, '200'), point(50, scenario === 'restart' ? '1' : '260'), point(110, '320')],
        'sensor.area': [point(-110, 'Hallway'), point(25, 'Landing'), point(100, 'unknown')],
        'sensor.room': scenario === 'missing' ? [] : [point(50, 'unknown'), point(180, scenario === 'return' ? 'Kitchen' : 'unknown')],
      };
    });
    root = createRoot(container);
    await act(async () =>
      root.render(
        createElement(PersonTimeline, {
          people: [
            {
              id: 'a',
              name: 'A',
              passages: [{ ...arrival, openedAt: closed - hour, confirmedAt: closed - hour + 2000 }, arrival],
              checks: new Map([[arrival.openedAt, check]]),
            },
          ],
          initialId: 'a',
          snapshot: now,
          connection: { sendMessagePromise } as unknown as import('home-assistant-js-websocket').Connection,
        })
      )
    );
    expect(text('.ph-gap')).toBe(scenario === 'match' ? 'Likely went out around 01:30' : 'No departure recorded');
    expect(text('h2')).toBe('Home');
    expect(container.querySelectorAll('article .ph-trip')).toHaveLength(2);
    expect(sendMessagePromise).toHaveBeenCalledTimes(1);
  }
);

it('explains an estimated return between departures without claiming a precise duration', () => {
  const exit = { ...arrival, direction: 'left' as const };
  show([
    { ...exit, openedAt: now - 5 * hour, confirmedAt: now - 5 * hour + 60000 },
    { ...arrival, source: 'return', status: 'uncertain', confirmedAt: null, openedAt: now - 3 * hour },
    exit,
  ]);
  expect(text('.ph-gap')).toBeUndefined();
  expect(container.textContent).toContain('Likely came home');
  expect(container.querySelectorAll('.ph-trip')).toHaveLength(3);
  expect(text('.ph-trip')).not.toContain('Home for');
  expect(text('h2')).toBe('Away');
});

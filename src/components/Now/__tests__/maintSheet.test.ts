// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { parseHouseUpcoming, type HouseUpcomingRow } from '../../../home/houseUpcoming';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const store = vi.hoisted(() => {
  type State = { entities: Record<string, unknown>; hassUrl: string; connection: object | null };
  let state: State = { entities: {}, hassUrl: '', connection: null };
  const listeners = new Set<(state: State) => void>();
  return {
    getState: () => state,
    setState(patch: Partial<State>) {
      state = { ...state, ...patch };
      listeners.forEach(listener => listener(state));
    },
    subscribe(listener: (state: State) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock('@hakit/core', async () => {
  const { useSyncExternalStore } = await import('react');
  const useHass = <T>(selector: (state: ReturnType<typeof store.getState>) => T): T =>
    useSyncExternalStore(store.subscribe, () => selector(store.getState()));
  return { useHass: Object.assign(useHass, store) };
});
vi.mock('@iconify/react', async () => {
  const { createElement } = await import('react');
  return { Icon: ({ icon, className }: { icon: string; className?: string }) => createElement('i', { 'data-icon': icon, className }) };
});

vi.mock('../plantPhotos', () => ({ plantPhoto: (key: string) => (key === 'monstera' ? '/photos/monstera.webp' : undefined) }));

const { MaintSheet, DONE_EVENT, UNDO_EVENT } = await import('../MaintSheet');

const FILTERS = {
  id: 'maint:dishwasher:filters',
  kind: 'maint',
  at: '2026-12-27T08:00:00+00:00',
  icon: 'mdi:dishwasher',
  title: 'Dishwasher filters + spray arms',
  detail: 'rinse filter + arms, 30 runs left, ~27.12',
  area: 'kitchen',
  audience: 'admin',
  done: 'tap',
  info: ['Every 30 runs (~2 months)', 'Counting from 15.10'],
  steps: ['Switch the dishwasher off.', 'Rinse the filters under running water.', 'Refit in reverse.'],
  warn: 'Never run the dishwasher without the filters and the lower spray arm.',
};

const NOW = Date.parse('2026-10-15T10:30:00Z');
const parse = (raw: Record<string, unknown>): HouseUpcomingRow =>
  parseHouseUpcoming({ expires: '2026-10-15T10:45:00+00:00', rows: [raw] }, NOW)[0];
const without = (...keys: string[]) => Object.fromEntries(Object.entries(FILTERS).filter(([key]) => !keys.includes(key)));

let root: Root;
let send: Mock<(message: unknown) => Promise<unknown>>;
let onClose: Mock<() => void>;

beforeEach(() => {
  send = vi.fn(() => Promise.resolve(null));
  store.setState({ connection: { sendMessagePromise: send } });
  onClose = vi.fn<() => void>();
  root = createRoot(document.createElement('div'));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

async function open(row: HouseUpcomingRow, isAdmin = true) {
  await act(async () => {
    root.render(createElement(MaintSheet, { row, isAdmin, onClose }));
  });
}

const text = () => document.body.querySelector('.maint-body, .rober2-maint-body')?.textContent ?? '';
const buttons = () => [...document.body.querySelectorAll<HTMLButtonElement>('.maint-body button, .rober2-maint-body button')];
const button = (label: string) => buttons().find(b => b.textContent?.includes(label));
async function press(label: string) {
  const target = button(label);
  expect(target, label).toBeDefined();
  await act(async () => {
    target?.click();
  });
}
const sent = () => send.mock.calls.map(([message]) => message);

describe('the sheet of a maintenance row', () => {
  it('shows what the row says, with the guide behind the info button', async () => {
    await open(parse(FILTERS));
    expect(document.body.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Dishwasher filters + spray arms');
    expect(text()).toContain('rinse filter + arms, 30 runs left, ~27.12');
    expect(text()).toContain('Every 30 runs (~2 months)');
    expect(text()).toContain('Counting from 15.10');
    expect(document.body.querySelector('.maint-guide')).toBeNull();
    expect(text()).not.toContain('Switch the dishwasher off.');
    expect(document.body.querySelector('.appliance-glyph [data-icon="mdi:dishwasher"]')).not.toBeNull();
  });

  it('opens and closes the guide: the safety note first, then the steps in order', async () => {
    await open(parse(FILTERS));
    const how = button('How to');
    expect(how?.getAttribute('aria-expanded')).toBe('false');
    await press('How to');
    expect(button('How to')?.getAttribute('aria-expanded')).toBe('true');
    expect(document.body.querySelector('.maint-warn')?.textContent).toBe(
      'Never run the dishwasher without the filters and the lower spray arm.'
    );
    expect([...document.body.querySelectorAll('.maint-steps li')].map(li => li.textContent)).toEqual(FILTERS.steps);
    expect(document.body.querySelector('ol.maint-steps')).not.toBeNull();
    expect(button('How to')?.getAttribute('aria-controls')).toBe(document.body.querySelector('.maint-guide')?.id);
    await press('How to');
    expect(document.body.querySelector('.maint-guide')).toBeNull();
  });

  it('has no info button for a row without steps and no note without one', async () => {
    await open(parse(without('steps', 'warn')));
    expect(button('How to')).toBeUndefined();
    await act(async () => root.unmount());
    root = createRoot(document.createElement('div'));
    await open(parse(without('warn')));
    await press('How to');
    expect(document.body.querySelector('.maint-warn')).toBeNull();
    expect(document.body.querySelectorAll('.maint-steps li')).toHaveLength(3);
  });
});

describe('the Done button', () => {
  it('goes through the coffee script for a named user who is not an admin, and so does Undo', async () => {
    const row = parse({ ...without('audience'), id: 'maint:coffee:rinse', audience_users: ['Mikkel', 'Claudia'] });
    const call = (action: string) => ({
      type: 'call_service',
      domain: 'script',
      service: 'coffee_maintenance',
      service_data: { row: 'maint:coffee:rinse', action },
    });
    await open(row, false);
    await press('Done');
    await press('Yes, done');
    expect(sent()).toEqual([call('done')]);
    await press('Undo');
    expect(sent()).toEqual([call('done'), call('undo')]);
  });

  it('asks before it fires, and Cancel fires nothing', async () => {
    await open(parse(FILTERS));
    expect(button('Yes, done')).toBeUndefined();
    await press('Done');
    expect(text()).toContain('Mark it done? The count starts over.');
    expect(sent()).toEqual([]);
    await press('Cancel');
    expect(sent()).toEqual([]);
    expect(button('Done')).toBeDefined();
    expect(button('Yes, done')).toBeUndefined();
  });

  it('fires house_upcoming_done with the row id once it is confirmed, and says it is done', async () => {
    await open(parse(FILTERS));
    await press('Done');
    await press('Yes, done');
    expect(sent()).toEqual([{ type: 'fire_event', event_type: DONE_EVENT, event_data: { row: 'maint:dishwasher:filters' } }]);
    expect(DONE_EVENT).toBe('house_upcoming_done');
    expect(document.body.querySelector('[role="status"]')?.textContent).toContain('Marked done');
    expect(button('Undo')).toBeDefined();
    expect(button('Yes, done')).toBeUndefined();
  });

  it('takes it back with Undo, which fires house_upcoming_undo and brings the Done button back', async () => {
    await open(parse(FILTERS));
    await press('Done');
    await press('Yes, done');
    await press('Undo');
    expect(sent()[1]).toEqual({ type: 'fire_event', event_type: UNDO_EVENT, event_data: { row: 'maint:dishwasher:filters' } });
    expect(UNDO_EVENT).toBe('house_upcoming_undo');
    expect(document.body.querySelector('[role="status"]')).toBeNull();
    expect(button('Done')).toBeDefined();
    expect(button('Undo')).toBeUndefined();
  });

  it('is disabled while the event is on its way', async () => {
    let arrive: (value: unknown) => void = () => {};
    send.mockImplementationOnce(() => new Promise(resolve => (arrive = resolve)));
    await open(parse(FILTERS));
    await press('Done');
    await press('Yes, done');
    const busy = button('Marking done');
    expect(busy?.disabled).toBe(true);
    expect(sent()).toHaveLength(1);
    await act(async () => arrive(null));
    expect(text()).toContain('Marked done');
  });

  it('says so when Home Assistant does not take it, and lets it be tried again', async () => {
    send.mockRejectedValueOnce({ code: 'unauthorized', message: 'Unauthorized' });
    await open(parse(FILTERS));
    await press('Done');
    await press('Yes, done');
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('Home Assistant did not take that');
    expect(document.body.querySelector('[role="status"]')).toBeNull();
    expect(button('Done')).toBeDefined();
    await press('Done');
    await press('Yes, done');
    expect(document.body.querySelector('[role="alert"]')).toBeNull();
    expect(text()).toContain('Marked done');
    expect(sent()).toHaveLength(2);
  });

  it('stays done when the undo is refused', async () => {
    await open(parse(FILTERS));
    await press('Done');
    await press('Yes, done');
    send.mockRejectedValueOnce(new Error('offline'));
    await press('Undo');
    expect(document.body.querySelector('[role="alert"]')).not.toBeNull();
    expect(text()).toContain('Marked done');
    expect(button('Undo')).toBeDefined();
  });

  it('says so without a connection to Home Assistant and fires nothing', async () => {
    store.setState({ connection: null });
    await open(parse(FILTERS));
    await press('Done');
    await press('Yes, done');
    expect(sent()).toEqual([]);
    expect(document.body.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('is for admins only', async () => {
    await open(parse(FILTERS), false);
    expect(button('Done')).toBeUndefined();
    expect(text()).toContain('rinse filter + arms');
    expect(sent()).toEqual([]);
  });

  it('is only on a row that has one, and keeps its place after a Done', async () => {
    await open(parse(without('done')));
    expect(button('Done')).toBeUndefined();
    await act(async () => root.unmount());
    root = createRoot(document.createElement('div'));
    await open(parse(FILTERS));
    await press('Done');
    await press('Yes, done');
    await act(async () => {
      root.render(
        createElement(MaintSheet, {
          row: parse({
            ...FILTERS,
            detail: 'rinse filter + arms, 30 runs left, ~14.12',
            info: ['Every 30 runs (~2 months)', 'Done 15.10, no runs since'],
          }),
          isAdmin: true,
          onClose,
        })
      );
    });
    expect(text()).toContain('Done 15.10, no runs since');
    expect(text()).toContain('Marked done');
  });
});

describe('a row with a guide but no Done button', () => {
  const HYGIENE = {
    ...without('done', 'info'),
    id: 'maint:dishwasher:hygiene',
    title: 'Dishwasher hygiene run',
    detail: 'Intensive 75, due, last unknown',
  };

  it('shows the guide', async () => {
    await open(parse(HYGIENE));
    expect(button('Done')).toBeUndefined();
    await press('How to');
    expect(document.body.querySelectorAll('.maint-steps li')).toHaveLength(3);
    expect(sent()).toEqual([]);
  });
});

describe('Rober2 maintenance', () => {
  const sensor = 'sensor.rober2_sensor_time_left';
  const sensorButton = 'button.rober2_reset_sensor_consumable';
  const sensorLabel = 'Mark sensors cleaned';
  const resetButtons = [
    ['sensor', sensorButton, sensor, sensorLabel, 108000],
    ['filter', 'button.rober2_reset_air_filter_consumable', 'sensor.rober2_filter_time_left', 'Mark filter replaced', 540000],
    ['main_brush', 'button.rober2_reset_main_brush_consumable', 'sensor.rober2_main_brush_time_left', 'Mark main brush replaced', 1080000],
    ['side_brush', 'button.rober2_reset_side_brush_consumable', 'sensor.rober2_side_brush_time_left', 'Mark side brush replaced', 720000],
  ] as const;
  const row = (part: string, estimated = false) =>
    parse({
      ...without('done', 'info', ...(estimated ? [] : ['at'])),
      id: `maint:rober2:${part}`,
      title: `Rober2 ${part}`,
      detail: 'clean',
    });

  const publishCounter = (state: string, entity = sensor, resetButton = sensorButton, buttonState = 'unknown') =>
    act(async () => store.setState({ entities: { [resetButton]: { state: buttonState }, [entity]: { state } } }));

  it('uses a formatted estimate and an expandable maintenance guide', async () => {
    await open(row('sensor', true));
    expect(text()).toContain('Cleaning is expected around 27 December 2026.');
    const instructions = button('Cleaning instructions');
    const guide = document.getElementById(instructions?.getAttribute('aria-controls') ?? '');
    expect(guide?.hidden).toBe(true);
    await press('Cleaning instructions');
    expect(guide?.hidden).toBe(false);
    expect(instructions?.getAttribute('aria-expanded')).toBe('true');
  });

  it.each(resetButtons)('confirms and verifies the %s counter through Home Assistant', async (part, entity, source, label, full) => {
    await publishCounter('-600', source, entity);
    await open(row(part));
    expect(text()).toContain(part === 'sensor' ? 'Cleaning is due.' : 'Replacement is due.');
    expect(button(part === 'sensor' ? 'Cleaning instructions' : 'Replacement instructions')).toBeDefined();
    await press(label);
    expect(text()).toContain('This starts the maintenance counter over on Rober2.');
    expect(document.activeElement).toBe(button('Cancel'));
    await press('Cancel');
    expect(sent()).toEqual([]);
    expect(document.activeElement).toBe(button(label));
    await press(label);
    await press('Reset counter');
    expect(sent()).toEqual([{ type: 'call_service', domain: 'button', service: 'press', target: { entity_id: entity } }]);
    expect(text()).toContain('Waiting for the counter to update');
    expect(document.activeElement).toBe(document.querySelector('.rober2-maint-feedback'));
    await publishCounter(String(full + 1), source, entity);
    expect(text()).toContain('Waiting for the counter to update');
    await publishCounter(String(full - 20), source, entity);
    expect(text()).toContain('counter reset.');
    expect(button(label)).toBeUndefined();
    expect(button('Undo')).toBeUndefined();
  });

  it('only offers a reset to admins', async () => {
    await open(row('sensor'), false);
    expect(button(sensorLabel)).toBeUndefined();
  });

  it('disables the action while unavailable and shows an error on a rejected reset', async () => {
    await publishCounter('-600', sensor, sensorButton, 'unavailable');
    await open(row('sensor'));
    expect(button(sensorLabel)?.disabled).toBe(true);
    expect(text()).toContain('Counter reset is unavailable.');
    expect(sent()).toEqual([]);
    await publishCounter('-600');
    send.mockRejectedValueOnce(new Error('offline'));
    await press(sensorLabel);
    await press('Reset counter');
    expect(sent()).toHaveLength(1);
    expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('Home Assistant could not reset the counter');
    expect(button(sensorLabel)?.disabled).toBe(false);
  });

  it('reports an already full counter without sending a reset', async () => {
    await publishCounter('108000');
    await open(row('sensor'));
    await press(sensorLabel);
    await press('Reset counter');
    expect(sent()).toEqual([]);
    expect(text()).toContain('counter is already full');
    expect(text()).not.toContain('Sensor counter reset.');
  });

  it('waits for a current near-full counter after acknowledgment and times out without offering another reset', async () => {
    vi.useFakeTimers();
    try {
      let acknowledge: () => void = () => {};
      send.mockImplementationOnce(() => new Promise(resolve => (acknowledge = () => resolve(null))));
      await publishCounter('-600');
      await open(row('sensor'));
      await press(sensorLabel);
      await press('Reset counter');
      expect(text()).toContain('Sending the reset');
      await publishCounter('108000');
      await publishCounter('-600');
      await act(async () => acknowledge());
      expect(text()).toContain('Waiting for the counter to update');
      await act(async () => vi.advanceTimersByTime(120_000));
      expect(text()).toContain('counter did not update in time');
      expect(button(sensorLabel)).toBeUndefined();
      expect(sent()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a row with info lines only', () => {
  const PLANT = {
    id: 'maint:plant:test',
    kind: 'maint',
    icon: 'mdi:watering-can-outline',
    title: 'Water the test plant: 3 L',
    detail: 'soil 15%, water at 15%',
    area: 'dining_room',
    audience: 'admin',
    info: ['The big plant with banana leaves', 'On the floor by the window'],
  };

  it('shows what it says and its info lines, with no guide, no Done button and no other button', async () => {
    await open(parse(PLANT));
    expect(text()).toContain('soil 15%, water at 15%');
    expect([...document.body.querySelectorAll('.maint-info li')].map(li => li.textContent)).toEqual(PLANT.info);
    expect(buttons()).toEqual([]);
    expect(document.body.querySelector('.maint-guide')).toBeNull();
  });
});

describe('an overview row', () => {
  const PLANTS = {
    id: 'maint:plants',
    kind: 'maint',
    icon: 'mdi:sprout',
    title: 'Plants: next 27.10',
    detail: 'Next care of each plant',
    audience: 'admin',
    at: '2026-10-27T07:00:00+00:00',
    items: ['Fig: next 27.10, watered 20.10', 'Palm: next 29.10, watered 19.10', 'Aloe: next 2.11, watered 14.10'],
  };

  it('lists its lines in order under what it says, with no guide, no Done button and no room', async () => {
    await open(parse(PLANTS));
    expect([...document.body.querySelectorAll('.maint-items li')].map(li => li.textContent)).toEqual(PLANTS.items);
    expect([...(document.body.querySelector('.maint-body')?.children ?? [])].map(node => node.className)).toEqual([
      'maint-detail',
      'maint-items',
    ]);
    expect(buttons()).toEqual([]);
  });

  it('has the Done button of an administrator only when it says done is a tap', async () => {
    await open(parse({ ...PLANTS, done: 'tap' }));
    expect(buttons().map(b => b.textContent)).toEqual(['Done']);
    expect(document.body.querySelectorAll('.maint-items li')).toHaveLength(3);
    await act(async () => root.unmount());
    root = createRoot(document.createElement('div'));
    await open(parse({ ...PLANTS, done: 'tap' }), false);
    expect(buttons()).toEqual([]);
  });
});

describe('a plant row', () => {
  const MONSTERA = {
    id: 'maint:plant:monstera',
    kind: 'maint',
    icon: 'mdi:watering-can-outline',
    title: 'Water the Monstera: 1 L',
    detail: 'due since 30.10',
    area: 'kitchen',
    audience: 'admin',
    done: 'tap',
    photo: 'monstera',
    info: ['Big leaves with holes', 'Kitchen floor by the Rober2 dock', 'Every 10 days', 'Counting from 20.10'],
  };
  const withoutKeys = (...keys: string[]) => Object.fromEntries(Object.entries(MONSTERA).filter(([key]) => !keys.includes(key)));

  const picture = () => document.body.querySelector<HTMLImageElement>('.maint-body img');
  const infoLines = () => [...document.body.querySelectorAll<HTMLElement>('.maint-info li')];
  const pins = () => infoLines().map(line => line.querySelector('[data-icon="mdi:map-marker-outline"]') != null);

  it('shows its photo first in the sheet, then what the row says and its info lines', async () => {
    await open(parse(MONSTERA));
    expect(picture()?.getAttribute('src')).toBe('/photos/monstera.webp');
    expect(picture()?.getAttribute('alt')).toBe('');
    expect(picture()?.getAttribute('loading')).toBe('lazy');
    expect(picture()?.getAttribute('decoding')).toBe('async');
    expect(document.body.querySelectorAll('.maint-body img')).toHaveLength(1);
    expect([...(document.body.querySelector('.maint-body')?.children ?? [])].map(node => node.className)).toEqual([
      'maint-photo',
      'maint-detail',
      'maint-info',
      'maint-btn is-primary',
    ]);
    expect(text()).toContain('due since 30.10');
    expect(infoLines().map(line => line.textContent)).toEqual(MONSTERA.info);
  });

  it.each([
    ['a key that has no file', { ...MONSTERA, photo: 'orchid' }],
    ['no photo at all', withoutKeys('photo')],
  ])('shows no picture for %s, and everything else', async (_, raw) => {
    await open(parse(raw));
    expect(picture()).toBeNull();
    expect(document.body.querySelector('.maint-photo')).toBeNull();
    expect(text()).toContain('due since 30.10');
    expect(infoLines().map(line => line.textContent)).toEqual(MONSTERA.info);
    expect(button('Done')).toBeDefined();
  });

  it('marks the second info line, where the plant stands, with a pin and no other line', async () => {
    await open(parse(MONSTERA));
    expect(pins()).toEqual([false, true, false, false]);
    expect(infoLines()[1].className).toBe('is-where');
    expect(infoLines()[1].textContent).toBe('Kitchen floor by the Rober2 dock');
    expect(document.body.querySelectorAll('.maint-info [data-icon]')).toHaveLength(1);
  });

  it('keeps the pin on a plant whose photo has no file, since its lines are the same', async () => {
    await open(parse({ ...MONSTERA, photo: 'orchid' }));
    expect(pins()).toEqual([false, true, false, false]);
  });

  it('puts no pin on the info lines of a row without a photo', async () => {
    await open(parse(FILTERS));
    expect(infoLines().map(line => line.textContent)).toEqual(FILTERS.info);
    expect(pins()).toEqual([false, false]);
    expect(document.body.querySelectorAll('.maint-info [data-icon]')).toHaveLength(0);
  });

  it('asks before it fires the Done of the plant, and keeps the photo in view', async () => {
    await open(parse(MONSTERA));
    await press('Done');
    expect(text()).toContain('Mark it done? The count starts over.');
    expect(sent()).toEqual([]);
    await press('Yes, done');
    expect(sent()).toEqual([{ type: 'fire_event', event_type: DONE_EVENT, event_data: { row: 'maint:plant:monstera' } }]);
    expect(text()).toContain('Marked done');
    expect(picture()?.getAttribute('src')).toBe('/photos/monstera.webp');
  });

  it('shows the photo of a plant a sensor closes too, which has no Done button', async () => {
    await open(parse({ ...withoutKeys('done'), detail: 'soil 20%, water at 20%' }));
    expect(picture()?.getAttribute('src')).toBe('/photos/monstera.webp');
    expect(text()).toContain('soil 20%, water at 20%');
    expect(pins()).toEqual([false, true, false, false]);
    expect(buttons()).toEqual([]);
  });
});

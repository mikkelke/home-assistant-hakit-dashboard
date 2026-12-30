import { describe, expect, it } from 'vitest';
import type { HouseEventViewer } from '../houseEvents';
import {
  canViewerSeeUpcoming,
  dueRows,
  hasSheet,
  isDue,
  isUpcomingFor,
  MAX_ROW_ITEMS,
  parseHouseUpcoming,
  type HouseUpcomingRow,
} from '../houseUpcoming';

const MIKKEL: HouseEventViewer = { isAdmin: true, name: 'Mikkel', id: null };
const KRISTINE: HouseEventViewer = { isAdmin: false, name: 'Kristine', id: null };
const CLAUDIA: HouseEventViewer = { isAdmin: false, name: 'Claudia', id: null };
const RESOLVING: HouseEventViewer = { isAdmin: null, name: null, id: null };

const NOW = Date.parse('2026-10-14T05:00:00Z');
const LEASE = '2026-10-14T05:15:00+00:00';

/** The rows the publisher's dry run on 14.10.2026 gave, plus a named and a public rain row. */
const ROWS = [
  {
    id: 'rain:kristine',
    kind: 'rain',
    at: '2026-10-14T05:46:00+00:00',
    icon: 'mdi:weather-pouring',
    title: 'Rain at the office',
    detail: '07:46, 08:02 +5',
    chip: 'S-tog delayed',
    audience_users: ['Kristine'],
  },
  {
    id: 'rain:terrace',
    kind: 'rain',
    at: '2026-10-14T07:00:00+00:00',
    icon: 'mdi:weather-pouring',
    title: 'Rain forecast',
    detail: 'living-room terrace door open',
    area: 'living_room',
  },
  {
    id: 'maint:battery:sensor.ecowitt_battery_8351',
    kind: 'maint',
    icon: 'mdi:battery-alert-variant-outline',
    title: 'Roof weather station',
    detail: 'replace, 2x AA',
    area: 'rooftop',
    audience: 'admin',
  },
  {
    id: 'maint:washer:drum',
    kind: 'maint',
    icon: 'mdi:washing-machine',
    title: 'Washer drum clean',
    detail: 'Bomuld 90 monthly, last unknown',
    area: 'guest_bathroom',
    audience: 'admin',
  },
];

const parse = (rows: unknown, expires: unknown = LEASE, nowMs = NOW) => parseHouseUpcoming({ expires, rows }, nowMs);
const ids = (rows: HouseUpcomingRow[]) => rows.map(row => row.id);
const seenBy = (rows: HouseUpcomingRow[], viewer: HouseEventViewer) => ids(rows.filter(row => canViewerSeeUpcoming(row, viewer)));

describe('parseHouseUpcoming', () => {
  it('reads every field of a row', () => {
    const [named, rain, ws90] = parse(ROWS);
    expect(named).toEqual({
      id: 'rain:kristine',
      kind: 'rain',
      atMs: Date.parse('2026-10-14T05:46:00Z'),
      icon: 'mdi:weather-pouring',
      title: 'Rain at the office',
      detail: '07:46, 08:02 +5',
      chip: 'S-tog delayed',
      areaId: null,
      adminOnly: false,
      userId: null,
      users: ['Kristine'],
      skipNext: false,
      tapDone: false,
      info: [],
      steps: [],
      warn: null,
      items: [],
      photo: null,
      level: null,
    });
    expect(rain).toMatchObject({ areaId: 'living_room', adminOnly: false, users: null, chip: null });
    expect(ws90).toMatchObject({ atMs: null, adminOnly: true, users: null, areaId: 'rooftop' });
  });

  it('drops every row once the lease has run out, and without a lease or rows', () => {
    expect(ids(parse(ROWS, LEASE, Date.parse(LEASE) - 1))).toHaveLength(4);
    expect(parse(ROWS, LEASE, Date.parse(LEASE))).toEqual([]);
    expect(parseHouseUpcoming({ rows: ROWS }, NOW)).toEqual([]);
    expect(parse(ROWS, 'soon')).toEqual([]);
    expect(parseHouseUpcoming({ expires: LEASE }, NOW)).toEqual([]);
    expect(parseHouseUpcoming(undefined, NOW)).toEqual([]);
  });

  it('drops junk rows and keeps the rest', () => {
    const junk = [
      { kind: 'rain', title: 'No id' },
      { id: 'x1', kind: 'rain' },
      { id: 'x2', kind: 'storm', title: 'Unknown kind' },
      { id: 'x3', kind: 'rain', title: 'Bad time', at: 'tomorrow' },
      { id: 'x4', kind: 'rain', title: 'A number', detail: 5 },
      { id: 'x5', kind: 'rain', title: 'A boolean', chip: true },
      { id: 'x6', kind: 'rain', title: 'A null', area: null },
      { id: 'x7', kind: 'rain', title: 'A numeric time', at: 1760420760 },
      { id: 'x8', kind: 'rain', title: 'A nested object', icon: { name: 'x' } },
      { id: 'x9', kind: 'rain', title: 'A list of numbers', audience_users: [1] },
      'not a row',
      null,
    ];
    expect(ids(parse([...junk, ...ROWS]))).toEqual(ids(parse(ROWS)));
  });

  it('keeps all rows in publish order and falls back to a plain icon', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ id: `rain:${i}`, kind: 'rain', title: 'Rain', icon: 'javascript:x' }));
    const rows = parse(many);
    expect(rows.map(row => row.id)).toEqual(many.map(row => row.id));
    expect(rows[0].icon).toBe('mdi:information-outline');
  });
});

/** A tapped maintenance row as the publisher sends it on 15.10.2026. */
const SHEET_ROW = {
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

const OPEN_ROW = Object.fromEntries(Object.entries(SHEET_ROW).filter(([key]) => key !== 'audience'));

describe('the sheet of a maintenance row', () => {
  it('reads the Done button, the info lines, the steps and the safety note', () => {
    const [row] = parse([SHEET_ROW]);
    expect(row).toMatchObject({
      tapDone: true,
      info: ['Every 30 runs (~2 months)', 'Counting from 15.10'],
      steps: ['Switch the dishwasher off.', 'Rinse the filters under running water.', 'Refit in reverse.'],
      warn: 'Never run the dishwasher without the filters and the lower spray arm.',
      areaId: 'kitchen',
      adminOnly: true,
    });
    expect(hasSheet(row)).toBe(true);
  });

  it('opens a sheet for a guide alone, a Done button alone and info lines alone, and for nothing else', () => {
    const without = (...keys: string[]) => Object.fromEntries(Object.entries(SHEET_ROW).filter(([key]) => !keys.includes(key)));
    const [guide, done, info, plain] = parse([
      without('done', 'info'),
      without('steps', 'warn', 'info'),
      without('done', 'steps', 'warn'),
      without('done', 'steps', 'warn', 'info'),
    ]);
    expect([hasSheet(guide), hasSheet(done), hasSheet(info), hasSheet(plain)]).toEqual([true, true, true, false]);
    expect(done.warn).toBeNull();
    expect(info).toMatchObject({ tapDone: false, steps: [], warn: null, info: ['Every 30 runs (~2 months)', 'Counting from 15.10'] });
    expect(plain).toMatchObject({ tapDone: false, info: [], steps: [], warn: null });
  });

  it('keeps only the non-empty lines and trims them', () => {
    const [row] = parse([{ ...SHEET_ROW, info: [' one ', '', '  '], steps: ['', ' Rinse. '], warn: '  ' }]);
    expect(row).toMatchObject({ info: ['one'], steps: ['Rinse.'], warn: null });
  });

  it('gives only a maintenance row a sheet', () => {
    const [rain] = parse([{ ...ROWS[1], done: 'tap', info: ['x'], steps: ['Close the door.'], warn: 'Careful.' }]);
    expect(rain).toMatchObject({ tapDone: false, info: [], steps: [], warn: null });
    expect(hasSheet(rain)).toBe(false);
  });

  it('is a Done button only for done "tap"', () => {
    for (const bad of ['true', 'Tap', '']) {
      expect(parse([{ ...SHEET_ROW, done: bad }])[0].tapDone, bad).toBe(false);
    }
  });

  it('drops a row whose lines are not strings, as for any other field', () => {
    expect(
      parse([
        { ...SHEET_ROW, steps: ['Rinse.', 3] },
        { ...SHEET_ROW, info: [null] },
        { ...SHEET_ROW, warn: 5 },
      ])
    ).toEqual([]);
  });

  it('is seen by admins only', () => {
    const rows = parse([SHEET_ROW]);
    expect(seenBy(rows, MIKKEL)).toEqual(['maint:dishwasher:filters']);
    expect(seenBy(rows, KRISTINE)).toEqual([]);
    expect(seenBy(rows, RESOLVING)).toEqual([]);
  });

  it('is seen by the users it names and by admins, and offered as next only to those it names', () => {
    const rows = parse([{ ...OPEN_ROW, audience_users: ['Mikkel', 'Claudia'] }]);
    expect(rows[0]).toMatchObject({ adminOnly: false, users: ['Mikkel', 'Claudia'], tapDone: true });
    expect(seenBy(rows, MIKKEL)).toEqual([SHEET_ROW.id]);
    expect(seenBy(rows, CLAUDIA)).toEqual([SHEET_ROW.id]);
    expect(seenBy(rows, KRISTINE)).toEqual([]);
    expect(seenBy(rows, RESOLVING)).toEqual([]);
    expect([MIKKEL, CLAUDIA, KRISTINE].map(viewer => isUpcomingFor(rows[0], viewer))).toEqual([true, true, false]);
  });
});

/** The plants overview as the publisher sends it: the next care date in the title, one line for each plant. */
const OVERVIEW = {
  id: 'maint:plants',
  kind: 'maint',
  at: '2026-10-27T07:00:00+00:00',
  icon: 'mdi:sprout',
  title: 'Plants: next 27.10',
  audience: 'admin',
  items: ['Fig: next 27.10, watered 20.10', 'Palm: next 29.10, watered 19.10'],
};

describe('the overview lines of a row', () => {
  const without = (...keys: string[]) => Object.fromEntries(Object.entries(OVERVIEW).filter(([key]) => !keys.includes(key)));

  it('are read as they come, and a row of them opens a sheet with no Done button', () => {
    const [row] = parse([OVERVIEW]);
    expect(row).toMatchObject({ items: OVERVIEW.items, tapDone: false, steps: [], info: [], areaId: null, adminOnly: true });
    expect(hasSheet(row)).toBe(true);
  });

  it('keep only the non-empty lines, trimmed, and at most twenty', () => {
    expect(parse([{ ...OVERVIEW, items: [' one ', '', '  '] }])[0].items).toEqual(['one']);
    const many = Array.from({ length: 25 }, (_, index) => `Plant ${index + 1}: next 27.10`);
    expect(MAX_ROW_ITEMS).toBe(20);
    expect(parse([{ ...OVERVIEW, items: many }])[0].items).toEqual(many.slice(0, 20));
  });

  it('are ignored, at no cost to the row, when absent or not a list of strings', () => {
    for (const bad of [undefined, 'Fig: next 27.10', [1, 'Fig'], [null], { fig: 'next 27.10' }, []]) {
      const [row] = parse([bad === undefined ? without('items') : { ...OVERVIEW, items: bad }]);
      expect(row?.id, String(bad)).toBe('maint:plants');
      expect(row.items, String(bad)).toEqual([]);
      expect(hasSheet(row), String(bad)).toBe(false);
    }
  });

  it('belong to a maintenance row only', () => {
    expect(parse([{ ...ROWS[1], items: ['x'] }])[0].items).toEqual([]);
  });

  it('are seen by admins only, and an overview that names no room is never listed under To do, due or not', () => {
    const rows = parse([OVERVIEW, without('at')]);
    expect(seenBy(rows, MIKKEL)).toEqual(['maint:plants', 'maint:plants']);
    expect(seenBy(rows, KRISTINE)).toEqual([]);
    expect(isDue(rows[1])).toBe(true);
    expect(dueRows(rows, MIKKEL)).toEqual([]);
  });
});

/** A calendar plant's row as the publisher sends it: the notes lead its info lines, and the photo is the key of a file. */
const PLANT_ROW = {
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

describe('the photo of a plant row', () => {
  const without = (...keys: string[]) => Object.fromEntries(Object.entries(PLANT_ROW).filter(([key]) => !keys.includes(key)));

  it('is the key the publisher names, read with the info lines and the Done button of the row', () => {
    const [row] = parse([PLANT_ROW]);
    expect(row).toMatchObject({ photo: 'monstera', tapDone: true, info: PLANT_ROW.info, areaId: 'kitchen', adminOnly: true });
    expect(hasSheet(row)).toBe(true);
  });

  it('comes with a sheet for a plant a sensor closes, which has no Done button', () => {
    const [row] = parse([without('done')]);
    expect(row).toMatchObject({ photo: 'monstera', tapDone: false });
    expect(hasSheet(row)).toBe(true);
  });

  it('is trimmed, and none when it is absent, empty or no string', () => {
    expect(parse([{ ...PLANT_ROW, photo: ' peace_lily ' }])[0].photo).toBe('peace_lily');
    for (const none of [undefined, '', '  ', ['monstera']]) {
      const [row] = parse([none === undefined ? without('photo') : { ...PLANT_ROW, photo: none }]);
      expect(row?.id, String(none)).toBe('maint:plant:monstera');
      expect(row.photo, String(none)).toBeNull();
    }
  });

  it('belongs to a maintenance row only', () => {
    expect(parse([{ ...ROWS[1], photo: 'monstera' }])[0].photo).toBeNull();
  });

  it('drops a row whose photo is not a string, as for any other field', () => {
    expect(
      parse([
        { ...PLANT_ROW, photo: 5 },
        { ...PLANT_ROW, photo: null },
        { ...PLANT_ROW, photo: { key: 'monstera' } },
      ])
    ).toEqual([]);
  });
});

/** The ice bath's row as the publisher sends it: untimed, in the rooftop, public, and it says how thick the ice is. */
const ICE_ROW = {
  id: 'ice:bath',
  kind: 'rain',
  icon: 'mdi:snowflake',
  title: 'Ice bath: thick ice at 0.1 C since 03:10',
  area: 'rooftop',
  level: 'thick',
};

describe('the level of the ice bath row', () => {
  it('is thin or thick as the publisher says, on a row that is public and has no time', () => {
    const [thick, thin] = parse([ICE_ROW, { ...ICE_ROW, level: 'thin' }]);
    expect(thick).toMatchObject({ level: 'thick', kind: 'rain', adminOnly: false, users: null, atMs: null, areaId: 'rooftop' });
    expect(thin.level).toBe('thin');
  });

  it('is none for a row that names none, or a level this build does not know', () => {
    const unnamed = Object.fromEntries(Object.entries(ICE_ROW).filter(([key]) => key !== 'level'));
    expect(parse([unnamed])[0].level).toBeNull();
    expect(parse([{ ...ICE_ROW, level: 'slush' }])[0].level).toBeNull();
    expect(parse([{ ...ICE_ROW, level: '' }])[0].level).toBeNull();
    expect(parse([{ ...ICE_ROW, level: ['thick'] }])[0].level).toBeNull();
    expect(parse([ROWS[1]])[0].level).toBeNull();
  });

  it('drops a row whose level is neither text nor a list of text, as for any other field', () => {
    expect(
      parse([
        { ...ICE_ROW, level: 2 },
        { ...ICE_ROW, level: null },
      ])
    ).toEqual([]);
  });
});

/** Rows as the publisher sends them: a due row has no time, a row that is not due yet has one. */
const SOON = '2026-12-27T08:00:00+00:00';
const entry = (id: string, kind: string, extra: Record<string, string> = {}, area: string | null = 'kitchen') => ({
  id,
  kind,
  title: 'A job',
  audience: kind === 'maint' ? 'admin' : undefined,
  ...extra,
  ...(area ? { area } : {}),
});
const publish = (...raws: ReturnType<typeof entry>[]) =>
  parse(raws.map(raw => Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== undefined))));

describe('which rows are due', () => {
  it('is the row without a time that does not ask to be passed over', () => {
    const [untimed, timed, skipped] = publish(
      entry('maint:plant:fig', 'maint'),
      entry('maint:plant:palm', 'maint', { at: SOON }),
      entry('maint:dryer:plinth', 'maint', { next: 'skip' })
    );
    expect([isDue(untimed), isDue(timed), isDue(skipped)]).toEqual([true, false, false]);
  });

  it('lists the due rows that name a room and that the viewer sees, in publish order', () => {
    const rows = publish(
      entry('maint:plant:fig', 'maint'),
      entry('rain:terrace', 'rain', {}, 'living_room'),
      entry('maint:plant:palm', 'maint', { at: SOON }),
      entry('maint:dryer:plinth', 'maint', { next: 'skip' }),
      entry('maint:once:mites', 'maint', {}, null),
      entry('maint:battery:sensor.test_battery', 'maint', {}, 'hallway')
    );
    expect(ids(dueRows(rows, MIKKEL))).toEqual(['maint:plant:fig', 'rain:terrace', 'maint:battery:sensor.test_battery']);
    for (const viewer of [KRISTINE, CLAUDIA, RESOLVING])
      expect(ids(dueRows(rows, viewer)), viewer.name ?? 'resolving').toEqual(['rain:terrace']);
  });
});

describe('a rain row', () => {
  const MINUTE = 60_000;
  const rainAt = (minutesAhead: number, area: string | null = 'living_room') =>
    publish(entry('rain:terrace', 'rain', { at: new Date(NOW + minutesAhead * MINUTE).toISOString() }, area))[0];

  it('is always due in the room it names, whatever its hour, since the publisher has one only while a door is open and rain is forecast or falling', () => {
    for (const ahead of [-90, 0, 29, 31, 170])
      expect(ids(dueRows([rainAt(ahead)], KRISTINE)), `${ahead} min ahead`).toEqual(['rain:terrace']);
  });

  it('is listed for everyone who sees rain', () => {
    for (const viewer of [MIKKEL, KRISTINE, CLAUDIA, RESOLVING]) {
      expect(ids(dueRows([rainAt(120)], viewer)), viewer.name ?? 'resolving').toEqual(['rain:terrace']);
    }
  });

  it('is not listed without a room to show it in', () => {
    expect(dueRows([rainAt(10, null)], MIKKEL)).toEqual([]);
  });

  it('leaves maintenance to the general rule, whatever its time', () => {
    const soon = new Date(NOW + 10 * MINUTE).toISOString();
    expect(dueRows(publish(entry('maint:plant:fig', 'maint', { at: soon })), MIKKEL)).toEqual([]);
    expect(ids(dueRows(publish(entry('maint:plant:fig', 'maint')), MIKKEL))).toEqual(['maint:plant:fig']);
  });
});

describe('who sees which row', () => {
  it('shows maintenance to admins only, a named row to Kristine and admins, rain to everyone', () => {
    const rows = parse(ROWS);
    expect(seenBy(rows, MIKKEL)).toEqual(ids(rows));
    expect(seenBy(rows, KRISTINE)).toEqual(['rain:kristine', 'rain:terrace']);
    expect(seenBy(rows, CLAUDIA)).toEqual(['rain:terrace']);
    expect(seenBy(rows, RESOLVING)).toEqual(['rain:terrace']);
  });

  it('keeps a maintenance row without an audience admin only', () => {
    const rows = parse([{ id: 'maint:x', kind: 'maint', title: 'Rober2 filter' }]);
    expect(seenBy(rows, MIKKEL)).toEqual(['maint:x']);
    expect(seenBy(rows, KRISTINE)).toEqual([]);
    expect(seenBy(rows, RESOLVING)).toEqual([]);
  });

  it('restricts a personal task in Now, room badges and Next to its exact HA account', () => {
    const [task] = parse([{ ...PLANT_ROW, audience: 'user', audience_user_id: 'owner-id' }]);
    const owner = { ...MIKKEL, id: 'owner-id' };
    expect(canViewerSeeUpcoming(task, owner)).toBe(true);
    expect(dueRows([task], owner)).toEqual([task]);
    expect(isUpcomingFor(task, owner)).toBe(true);
    for (const viewer of [{ ...MIKKEL, id: 'another-admin' }, { ...CLAUDIA, id: 'owner-id' }, RESOLVING, MIKKEL]) {
      expect(canViewerSeeUpcoming(task, viewer)).toBe(false);
      expect(dueRows([task], viewer)).toEqual([]);
      expect(isUpcomingFor(task, viewer)).toBe(false);
    }
    for (const audience of [
      { audience: 'user' },
      { audience: 'user', audience_user_id: '  ' },
      { audience_user_id: 'id' },
      { audience: 'user', audience_user_id: 'id', audience_users: ['Mikkel'] },
      { audience: 'admin', audience_user_id: 'id' },
    ]) {
      expect(parse([{ id: 'maint:private', kind: 'maint', title: 'Private', ...audience }])).toEqual([]);
    }
  });

  it('drops a row with a misspelled, empty or conflicting audience instead of showing it to everyone', () => {
    const base = { id: 'rain:x', kind: 'rain', title: 'Rain forecast' };
    for (const audience of [
      { audience: 'Admin' },
      { audience: 'admins' },
      { audience: '' },
      { audience_users: [] },
      { audience_users: ['  '] },
      { audience_users: ['Kristine', ''] },
      { audience_users: 'Kristine' },
      { audience: 'admin', audience_users: ['Kristine'] },
      { audience: 'user', audience_user_id: 'id' },
    ]) {
      expect(parse([{ ...base, ...audience }])).toEqual([]);
    }
  });

  it('drops a train row, a kind the publisher no longer sends', () => {
    expect(parse([{ ...ROWS[0], id: 'train:kristine', kind: 'train' }])).toEqual([]);
  });

  it('keeps a row that asks to be passed over out of the next chip, but not out of sight', () => {
    const drum = { ...ROWS[3], at: '2026-10-14T05:00:00+00:00', next: 'skip' };
    const [skipped, other] = parse([drum, { ...drum, id: 'maint:other', next: 'show' }]);
    expect(skipped.skipNext).toBe(true);
    expect(isUpcomingFor(skipped, MIKKEL)).toBe(false);
    expect(canViewerSeeUpcoming(skipped, MIKKEL)).toBe(true);
    expect(other.skipNext).toBe(false);
    expect(isUpcomingFor(other, MIKKEL)).toBe(true);
  });

  it('offers the next chip a named row only for the people it names', () => {
    const [named, rain, ws90] = parse(ROWS);
    expect(isUpcomingFor(named, KRISTINE)).toBe(true);
    expect(isUpcomingFor(named, MIKKEL)).toBe(false);
    expect(isUpcomingFor(named, CLAUDIA)).toBe(false);
    expect(isUpcomingFor(rain, CLAUDIA)).toBe(true);
    expect(isUpcomingFor(ws90, MIKKEL)).toBe(true);
    expect(isUpcomingFor(ws90, KRISTINE)).toBe(false);
  });
});

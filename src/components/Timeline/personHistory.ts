import type { Connection } from 'home-assistant-js-websocket';
import { APARTMENT_DOOR_OPEN_ENTITY, FRONT_DOOR_LOCK_ENTITY, YALE_OPERATOR_ENTITY } from '../../config/entities';
import { toAttributePoints, toPoints, type HistoryPoint } from '../../home/eventHistory';
import type { HouseholdMember } from '../../home/household';
import type { RawHistoryEntry } from '../../utils/temperatureHistory';
import { departureChecks } from './departureEstimate';
import { isFar } from './gps';
import type { Passage } from './PersonTimeline';
import { isUnlock, readPhoneLost, type DoorEvidence, type PhoneLost } from './phoneLost';

type History = Record<string, (RawHistoryEntry & { a?: Record<string, unknown> })[]>;
const entry = 'sensor.door_entry';
const minute = 60000;
const maxInterruptionMs = 30_000;
const maxOutageMs = 15 * minute;
const week = 7 * 24 * 60 * minute;

export const roomSensor = (member: HouseholdMember) => `sensor.${member.key}_ble_room`;

function changes(rows: HistoryPoint[]) {
  return rows.filter((p, i) => !i || p.state !== rows[i - 1].state);
}

function manualUnlocks(raw: History) {
  return changes(toPoints(raw[YALE_OPERATOR_ENTITY])).filter(
    (p, i, rows) => p.state === 'Manual Unlock' && i > 0 && !['unknown', 'unavailable'].includes(rows[i - 1].state)
  );
}

/** Unlocks from the inside that the door contact saw no opening for. It misses one now and then. */
function missedOpenings(raw: History, door: HistoryPoint[]) {
  return manualUnlocks(raw).filter(
    p =>
      door.filter(d => d.ts <= p.ts).at(-1)?.state === 'off' &&
      !door.some(d => d.state === 'on' && d.ts >= p.ts - 2 * minute && d.ts <= p.ts + 4 * minute)
  );
}

/** Phone changes without the ones a network outage made up. After an outage an absent phone can read home for
 * minutes, but one that was away before and is away again behind a closed door never came back. */
function phoneChanges(rows: HistoryPoint[], door: HistoryPoint[]) {
  const all = changes(rows);
  const out: HistoryPoint[] = [];
  for (let i = 0; i < all.length; i++) {
    const p = all[i];
    if (['unknown', 'unavailable'].includes(p.state) && out.at(-1)?.state === 'not_home') {
      const end = all.map(q => q.state === 'not_home' && q.ts > p.ts && q.ts <= p.ts + maxOutageMs).lastIndexOf(true);
      const closed = door.filter(d => d.ts <= p.ts).at(-1)?.state === 'off' && !door.some(d => d.ts > p.ts && d.ts <= all[end]?.ts);
      if (end >= 0 && closed) {
        i = end;
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

function restartsIn(raw: History) {
  return toPoints(raw[entry]).filter(p => ['none', 'unavailable'].includes(p.state));
}

export function personHistory(
  raw: History,
  member: HouseholdMember,
  now: number,
  home?: Record<string, unknown>,
  lost: readonly PhoneLost[] = []
) {
  const door = changes(toPoints(raw[APARTMENT_DOOR_OPEN_ENTITY]));
  const restarts = restartsIn(raw);
  const labels = toAttributePoints(raw[entry]);
  const phone = phoneChanges(toPoints(raw[member.personEntityId]), door);
  const moves = phone.map((p, i): Passage => {
    const direction = p.state === 'home' ? 'entered' : p.state === 'not_home' ? 'left' : 'unknown';
    const prev = phone[i - 1]?.state;
    return {
      openedAt: p.ts,
      wifiAt: p.ts,
      confirmedAt: null,
      direction,
      status: 'uncertain',
      source: !['home', 'not_home'].includes(prev) || direction === 'unknown' ? 'baseline' : 'phone',
    };
  });

  const openings = door.filter(p => p.state === 'on');
  const missed = missedOpenings(raw, door);
  const named = new Map<number, { direction: 'entered' | 'left'; decided: number; conflict: boolean }>();
  const unlinked = new Set<number>();
  for (const { attributes: a, ts } of labels) {
    if (![a.entered, a.left].some(group => Array.isArray(group) && group.includes(member.name))) continue;
    const stamp = Date.parse(String(a.door_opened_at));
    const decided = Date.parse(String(a.decided_at));

    // DoorEntry timestamps its callback to whole seconds. Recorder timestamps the contact.
    const near = openings.filter(p => stamp - 2000 <= p.ts && p.ts < stamp + 1000);
    if (near.length !== 1 || !(decided >= stamp && decided <= stamp + 90000 && decided <= now)) {
      const t = Number.isFinite(stamp) ? stamp : ts;
      if (t >= now - week && t <= now) unlinked.add(t);
      continue;
    }
    const t = near[0].ts;
    for (const direction of ['entered', 'left'] as const) {
      if (!Array.isArray(a[direction]) || !a[direction].includes(member.name)) continue;
      const old = named.get(t);
      named.set(t, { direction, decided, conflict: !!old && (old.conflict || old.direction !== direction || old.decided !== decided) });
    }
  }

  const candidates = Array.from(named, ([openedAt, { direction, decided, conflict }]) => {
    const lo = direction === 'entered' ? openedAt - 2 * minute : openedAt;
    const edges = moves.filter(
      p => p.source === 'phone' && p.direction === direction && p.openedAt >= lo && p.openedAt <= openedAt + 15 * minute
    );
    return { openedAt, direction, edges, conflict, decided };
  });
  const diagnostics = [...unlinked];
  const confirmed = new Map<Passage, Passage>();
  for (const c of candidates) {
    const { openedAt, edges, direction, decided } = c;
    const index = door.findIndex(p => p.ts === openedAt);
    const close = door[index + 1];
    const edge = edges[0];
    const finish = Math.max(decided, close?.ts, edge?.openedAt);
    if (
      decided < openedAt ||
      c.conflict ||
      restarts.some(p => p.ts > Math.min(openedAt, edge?.openedAt ?? openedAt) && p.ts <= finish) ||
      edges.length !== 1 ||
      candidates.some(other => other !== c && other.edges.includes(edge)) ||
      door[index - 1]?.state !== 'off' ||
      close?.state !== 'off' ||
      !(finish <= now && finish <= openedAt + 15 * minute) ||
      door.some(p => p.ts > Math.min(openedAt, edge.openedAt) && p.ts <= finish && p.ts !== openedAt && p !== close) ||
      moves.some(p => p !== edge && p.openedAt >= Math.min(openedAt, edge.openedAt) && p.openedAt <= finish)
    ) {
      if (openedAt >= now - week) diagnostics.push(openedAt);
      continue;
    }
    confirmed.set(edge, { openedAt, closedAt: close.ts, wifiAt: edge.openedAt, confirmedAt: finish, direction, status: 'confirmed' });
  }
  diagnostics.sort((a, b) => a - b);
  // The door is the only way in or out, so a phone that changed sides did it at an opening.
  const outside = toAttributePoints(raw[member.gpsEntityId]).filter(p => isFar(p.attributes, home));
  const others = labels
    .filter(({ attributes: a }) => [a.entered, a.left].some(group => Array.isArray(group) && group.length))
    .map(p => Date.parse(String(p.attributes.door_opened_at)));
  const claimed = (t: number) => others.some(stamp => stamp - 2000 <= t && t < stamp + 1000);
  let last = -Infinity;
  const all = moves
    .flatMap((edge, i): Passage[] => {
      const match = confirmed.get(edge);
      if (!match) {
        const drop = lost.find(p => p.at === edge.openedAt);
        if (drop && drop.until < (drop.back ?? now)) return [{ ...edge, openedAt: drop.until, direction: 'unknown', source: 'baseline' }];
        if (drop || lost.some(p => p.back === edge.openedAt && p.back <= p.until)) return [];
      }
      const trip = match ?? inferTrip(edge, i);
      if (trip !== edge) last = trip.openedAt;
      return [trip];
    })
    .sort((a, b) => a.openedAt - b.openedAt);

  function inferTrip(edge: Passage, i: number): Passage {
    if (edge.source !== 'phone') return edge;
    const wifi = edge.openedAt;
    const next = moves[i + 1]?.openedAt ?? now;
    const [from, to] = edge.direction === 'left' ? [wifi, next] : [moves[i - 1].openedAt, wifi];
    const gps = outside.some(p => p.ts >= from && p.ts <= to);
    const unlock =
      edge.direction === 'left' ? missed.filter(p => p.ts > last && p.ts >= wifi - 15 * minute && p.ts <= wifi).at(-1) : undefined;
    if (next - wifi < 2 * minute || !(gps || to - from >= 10 * minute)) return edge;
    const near = openings
      .filter(
        p => p.ts > Math.max(last, edge.direction === 'entered' ? from : 0) && p.ts >= wifi - 15 * minute && p.ts <= wifi + 3 * minute
      )
      .sort((a, b) => Math.abs(a.ts - wifi) - Math.abs(b.ts - wifi));
    const opening =
      near.find(p => named.get(p.ts)?.direction === edge.direction) ?? near.find(p => !named.has(p.ts) && (gps || !claimed(p.ts)));
    if (!opening && !unlock && !gps) return edge;
    return { ...edge, source: 'door', openedAt: (opening ?? unlock)?.ts ?? wifi };
  }
  const seed = all.filter(p => p.openedAt < now - week).at(-1);
  const passages = all.filter(p => p.openedAt >= now - week);
  if (seed) passages.unshift({ ...seed, source: 'baseline' });
  // Bridge only after matching so a recovery can never confirm a crossing.
  const timeline: Passage[] = [];
  for (let i = 0; i < passages.length; i++) {
    const previous = timeline.at(-1);
    const gap = passages[i];
    const recovery = passages[i + 1];
    if (
      previous &&
      (previous.source === 'door' || (previous.status === 'confirmed' && !previous.source)) &&
      gap.direction === 'unknown' &&
      recovery?.source === 'baseline' &&
      recovery.direction === previous.direction &&
      recovery.openedAt - gap.openedAt <= maxInterruptionMs &&
      door.filter(p => p.ts < gap.openedAt).at(-1)?.state === 'off' &&
      !door.some(p => p.ts >= gap.openedAt && p.ts <= recovery.openedAt) &&
      !restarts.some(p => p.ts >= gap.openedAt && p.ts <= recovery.openedAt)
    ) {
      i++;
      continue;
    }
    timeline.push(gap);
  }
  for (const t of diagnostics) {
    if (timeline.some(p => p.source === 'door' && p.openedAt === t)) continue;
    const prev = timeline
      .filter(p => p.openedAt < t)
      .sort((a, b) => a.openedAt - b.openedAt)
      .at(-1);
    if (prev && !prev.source && prev.status === 'confirmed')
      timeline.push({ openedAt: t, direction: prev.direction, status: 'uncertain', source: 'baseline', confirmedAt: null });
  }
  timeline.sort((a, b) => a.openedAt - b.openedAt);
  const checks = departureChecks(member, timeline, phone, door, labels, restarts);
  return { id: member.personEntityId, name: member.name, passages: timeline, diagnostics, checks };
}

export async function readPersonHistory(
  connection: Connection,
  members: readonly HouseholdMember[],
  now: number,
  home?: Record<string, unknown>
) {
  const ids = [
    APARTMENT_DOOR_OPEN_ENTITY,
    FRONT_DOOR_LOCK_ENTITY,
    YALE_OPERATOR_ENTITY,
    entry,
    ...members.flatMap(m => [m.personEntityId, m.gpsEntityId]),
  ];
  const raw = await connection.sendMessagePromise<History>({
    type: 'history/history_during_period',
    start_time: new Date(now - week - 20 * minute).toISOString(),
    end_time: new Date(now).toISOString(),
    entity_ids: ids,
    minimal_response: false,
    no_attributes: false,
    significant_changes_only: false,
  });

  const door = changes(toPoints(raw[APARTMENT_DOOR_OPEN_ENTITY]));
  const doorAt = Math.max(0, ...[...door.filter(p => p.state === 'on'), ...missedOpenings(raw, door)].map(p => p.ts));
  const lock = changes(toPoints(raw[FRONT_DOOR_LOCK_ENTITY]));
  const used = [...door.filter(p => p.state === 'on'), ...lock.filter(p => isUnlock(p.state)), ...manualUnlocks(raw)].map(p => p.ts);
  const evidence: DoorEvidence = { door, lock, used, restarts: restartsIn(raw).map(p => p.ts) };
  return Promise.all(
    members.map(async member => {
      const phone = toPoints(raw[member.personEntityId]);
      const signals = phoneChanges(phone, door);
      const lastSignal = signals.at(-1);
      const lost = await readPhoneLost(
        connection,
        roomSensor(member),
        signals,
        evidence,
        toAttributePoints(raw[member.gpsEntityId]),
        now,
        home
      );
      return {
        ...personHistory(raw, member, now, home, lost),
        gpsId: member.gpsEntityId,
        doorAt,
        roomId: roomSensor(member),
        lastSignal,
        recordedAt: phone.at(-1)?.ts ?? 0,
        lost: lost.find(p => p.at === lastSignal?.ts),
      };
    })
  );
}

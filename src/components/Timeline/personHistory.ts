import type { Connection } from 'home-assistant-js-websocket';
import { APARTMENT_DOOR_OPEN_ENTITY } from '../../config/entities';
import { toAttributePoints, toPoints, type HistoryPoint } from '../../home/eventHistory';
import type { HouseholdMember } from '../../home/household';
import type { RawHistoryEntry } from '../../utils/temperatureHistory';
import { departureChecks, unnamedOpening } from './departureEstimate';
import type { Passage } from './PersonTimeline';

type History = Record<string, (RawHistoryEntry & { a?: Record<string, unknown> })[]>;
const visitor = 'sensor.untracked_visitor';
const entry = 'sensor.door_entry';
const minute = 60000;
const maxInterruptionMs = 30_000;
const week = 7 * 24 * 60 * minute;

function changes(rows: HistoryPoint[]) {
  return rows.filter((p, i) => !i || p.state !== rows[i - 1].state);
}

export function personHistory(raw: History, member: HouseholdMember, now: number) {
  const door = changes(toPoints(raw[APARTMENT_DOOR_OPEN_ENTITY]));
  const restarts = toPoints(raw[entry]).filter(p => ['none', 'unavailable'].includes(p.state));
  const labels = toAttributePoints(raw[entry]);
  const phone = changes(toPoints(raw[member.personEntityId]));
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
  // The door decision precedes a delayed Wi-Fi return. Only fill an unclaimed edge after a confirmed exit.
  const visitors = changes(toPoints(raw[visitor]));
  const all = moves
    .map((edge, i): Passage => {
      const matched = confirmed.get(edge);
      if (matched) return matched;
      const exit = confirmed.get(moves[i - 1]);
      if (edge.source !== 'phone' || edge.direction !== 'entered' || exit?.direction !== 'left' || !exit.wifiAt || !exit.confirmedAt)
        return edge;
      const { confirmedAt, wifiAt } = exit;
      const wifi = edge.openedAt;
      const until = wifi + 2 * minute;
      if (until > now || moves[i + 1]?.openedAt <= until || candidates.some(c => c.edges.includes(edge))) return edge;
      const contacts = door.filter(p => p.ts > confirmedAt && p.ts >= wifi - 15 * minute && p.ts <= until);
      if (contacts.length !== 2 || contacts[0].state !== 'on' || contacts[1].state !== 'off') return edge;
      const openedAt = contacts[0].ts;
      const closedAt = contacts[1].ts;
      if (closedAt > wifi || openedAt - wifiAt < 5 * minute || openedAt < now - week) return edge;
      if (restarts.some(p => p.ts >= wifiAt && p.ts <= until)) return edge;
      if (visitors.filter(p => p.ts <= openedAt).at(-1)?.state !== 'none' || visitors.some(p => p.ts > openedAt && p.ts <= until))
        return edge;
      if (door.filter(p => p.ts < openedAt).at(-1)?.state !== 'off') return edge;
      if (door.some(p => p.ts > confirmedAt && p.ts <= until && !['on', 'off'].includes(p.state))) return edge;
      if (!unnamedOpening(labels, openedAt)) return edge;
      return { ...edge, source: 'return', openedAt, closedAt };
    })
    .sort((a, b) => a.openedAt - b.openedAt);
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
      previous?.status === 'confirmed' &&
      !previous.source &&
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

export async function readPersonHistory(connection: Connection, members: readonly HouseholdMember[], now: number) {
  const ids = [APARTMENT_DOOR_OPEN_ENTITY, entry, visitor, ...members.map(m => m.personEntityId)];
  const raw = await connection.sendMessagePromise<History>({
    type: 'history/history_during_period',
    start_time: new Date(now - week - 20 * minute).toISOString(),
    end_time: new Date(now).toISOString(),
    entity_ids: ids,
    minimal_response: false,
    no_attributes: false,
    significant_changes_only: false,
  });

  return members.map(member => {
    const phone = toPoints(raw[member.personEntityId]);
    return {
      ...personHistory(raw, member, now),
      roomId: `sensor.${member.key}_ble_room`,
      lastSignal: changes(phone).at(-1),
      recordedAt: phone.at(-1)?.ts ?? 0,
    };
  });
}

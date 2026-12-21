import type { Connection } from 'home-assistant-js-websocket';
import { ARRIVAL_RESIDENTS, LANDING_AREA } from '../../home/eventDetail';
import { toPoints, type AttributePoint, type HistoryPoint } from '../../home/eventHistory';
import type { RawHistoryEntry } from '../../utils/temperatureHistory';
import type { HouseholdMember } from '../../home/household';
import type { Passage } from './PersonTimeline';

const minute = 60_000;
const proxy = 'sensor.ble_proxy_landing_uptime';
const visitor = 'sensor.untracked_visitor';

export interface DepartureCheck {
  opened: number;
  closed: number;
  disconnected: number;
  area: string;
  room: string;
}

function during(rows: HistoryPoint[], from: number, to: number) {
  return rows.filter(p => p.ts > from && p.ts <= to);
}

function at(rows: HistoryPoint[], time: number) {
  return rows.filter(p => p.ts <= time).at(-1)?.state;
}

export function unnamedOpening(labels: AttributePoint[], opened: number) {
  const decisions = labels.filter(p => {
    const t = Date.parse(String(p.attributes.door_opened_at));
    return opened >= t - 2000 && opened < t + 1000;
  });
  if (decisions.length !== 1) return false;
  const { entered, left, decided_at } = decisions[0].attributes;
  const decided = Date.parse(String(decided_at));
  if (
    !(decided >= opened && decided <= opened + 90000) ||
    !Array.isArray(entered) ||
    entered.length ||
    !Array.isArray(left) ||
    left.length
  )
    return false;
  return true;
}

// Only explain gaps between two confirmed arrivals. Never add a passage or change its direction.
export function departureChecks(
  member: HouseholdMember,
  trips: Passage[],
  phone: HistoryPoint[],
  door: HistoryPoint[],
  labels: AttributePoint[],
  restarts: HistoryPoint[]
) {
  const checks = new Map<number, DepartureCheck>();
  const area = ARRIVAL_RESIDENTS.find(r => r.name === member.name)?.areaSensor;
  if (!area) return checks;
  const confirmed = trips.filter(p => !p.source && p.status === 'confirmed');
  for (let i = 1; i < confirmed.length; i++) {
    const before = confirmed[i - 1];
    const after = confirmed[i];
    if (before.direction !== 'entered' || after.direction !== 'entered' || before.confirmedAt == null || !before.wifiAt || !after.wifiAt)
      continue;
    const changes = during(phone, before.wifiAt, after.wifiAt);
    if (changes.length !== 2 || changes[0].state !== 'not_home' || changes[1].state !== 'home') continue;
    const disconnected = changes[0].ts;
    if (after.wifiAt - disconnected < 2 * minute) continue;
    const contacts = during(door, before.confirmedAt, disconnected);
    const open = contacts.at(-2);
    const close = contacts.at(-1);
    if (open?.state !== 'on' || close?.state !== 'off' || at(door, open.ts - 1) !== 'off') continue;
    const opened = open.ts;
    const closed = close.ts;
    if (
      closed - opened > 15 * minute ||
      disconnected - closed > 15 * minute ||
      disconnected >= after.openedAt ||
      closed + 4 * minute > after.openedAt
    )
      continue;
    if (during(restarts, opened, disconnected).length) continue;
    if (!unnamedOpening(labels, opened)) continue;
    checks.set(after.openedAt, { opened, closed, disconnected, area, room: `sensor.${member.key}_ble_room` });
  }
  return checks;
}

function absent(rows: HistoryPoint[], from: number, to: number) {
  return at(rows, from) === 'unknown' && during(rows, from, to).every(p => p.state === 'unknown');
}

export async function supportsDeparture(connection: Connection, check: DepartureCheck) {
  const { opened, closed, disconnected, area, room } = check;
  const end = Math.max(closed + 4 * minute, disconnected);
  const raw = await connection.sendMessagePromise<Record<string, RawHistoryEntry[]>>({
    type: 'history/history_during_period',
    entity_ids: [area, room, proxy, visitor],
    start_time: new Date(Math.min(opened, closed - 2 * minute) - minute).toISOString(),
    end_time: new Date(end + 1000).toISOString(),
    minimal_response: true,
    no_attributes: true,
    significant_changes_only: false,
  });
  const visitors = toPoints(raw[visitor]);
  if (at(visitors, opened) !== 'none' || during(visitors, opened, closed).some(p => p.state !== 'none')) return false;
  const uptime = during(toPoints(raw[proxy]), closed - 90000, closed + 150000);
  if (uptime.length < 3 || uptime[0].ts > closed || uptime[uptime.length - 1].ts < closed + minute) return false;
  if (
    !uptime.every(
      (p, i) =>
        Number.isFinite(Number(p.state)) && (!i || (p.ts - uptime[i - 1].ts <= 90000 && Number(p.state) > Number(uptime[i - 1].state)))
    )
  )
    return false;
  const locations = toPoints(raw[area]);
  const inside = [at(locations, closed - 2 * minute), ...during(locations, closed - 2 * minute, closed).map(p => p.state)];
  return (
    inside.some(s => s && ![LANDING_AREA, 'unknown', 'unavailable', 'not_home'].includes(s)) &&
    during(locations, closed - minute, closed + minute).some(p => p.state === LANDING_AREA) &&
    absent(toPoints(raw[room]), closed + 90000, Math.max(closed + 210000, disconnected)) &&
    absent(locations, closed + 150000, end)
  );
}

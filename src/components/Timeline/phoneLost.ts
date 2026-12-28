import type { Connection } from 'home-assistant-js-websocket';
import { LANDING_AREA } from '../../home/eventDetail';
import { toAttributePoints, toPoints, type AttributePoint, type HistoryPoint } from '../../home/eventHistory';
import type { RawHistoryEntry } from '../../utils/temperatureHistory';
import { at } from './departureEstimate';
import { isFar } from './gps';

const minute = 60_000;
const recheckMs = 5 * minute;
const answerMs = 5_000;
export const maxBleAgeMs = 90_000;
export const maxLostMs = 8 * 60 * minute;

/** A phone that dropped off Wi-Fi while it was heard indoors. It says where the phone is, never that a person came or went. */
export interface PhoneLost {
  at: number;
  /** When it stops counting as home. */
  until: number;
  /** `left` when the door or lock was used or the phone was seen outside; `unknown` after eight hours or a data gap. */
  then: 'left' | 'unknown';
  back?: number;
}

export interface DoorEvidence {
  door: HistoryPoint[];
  lock: HistoryPoint[];
  /** Openings and unlocks. */
  used: number[];
  restarts: number[];
}

export const isUnlock = (state: string | undefined) => state === 'unlocked' || state === 'unlocking';

export function indoors(state: string, attributes: Record<string, unknown>) {
  const { fresh_scanners } = attributes;
  return (
    ![LANDING_AREA, 'unknown', 'unavailable', 'not_home', ''].includes(state) && typeof fresh_scanners === 'number' && fresh_scanners >= 3
  );
}

/** When data went missing and when it came back. */
function gapTimes(rows: HistoryPoint[], missing: string[]) {
  return rows.filter((p, i) => missing.includes(p.state) || missing.includes(rows[i - 1]?.state)).map(p => p.ts);
}

async function readRoom(connection: Connection, id: string, from: number, to: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>(resolve => {
    timer = setTimeout(() => resolve(undefined), answerMs);
  });
  const answer = connection.sendMessagePromise<Record<string, RawHistoryEntry[]>>({
    type: 'history/history_during_period',
    start_time: new Date(from).toISOString(),
    end_time: new Date(to).toISOString(),
    entity_ids: [id],
    minimal_response: false,
    no_attributes: false,
    significant_changes_only: false,
  });
  const raw = await Promise.race([answer, late])
    .catch(() => undefined)
    .finally(() => clearTimeout(timer));
  // The first row is the state in force at the start and may carry the start as its time, so it proves nothing.
  return (raw?.[id] ?? []).flatMap(entry => {
    const [point] = toPoints([entry]);
    return point?.ts > from ? [{ ...point, heard: indoors(point.state, toAttributePoints([entry])[0]?.attributes ?? {}) }] : [];
  });
}

export async function readPhoneLost(
  connection: Connection,
  roomId: string,
  phone: HistoryPoint[],
  { door, lock, used, restarts }: DoorEvidence,
  fixes: AttributePoint[],
  now: number,
  home?: Record<string, unknown>
): Promise<PhoneLost[]> {
  const noData = ['unknown', 'unavailable', 'jammed'];
  const houseGaps = [...gapTimes(door, noData), ...gapTimes(lock, noData), ...restarts];
  const closed = (t: number) => at(door, t) === 'off' && at(lock, t) === 'locked';

  const found = await Promise.all(
    phone.map(async ({ ts, state }, i): Promise<PhoneLost | undefined> => {
      if (state !== 'not_home' || phone[i - 1]?.state !== 'home') return;
      const next = phone[i + 1];
      const limit = ts + maxLostMs;
      const end = Math.min(next?.ts ?? now, limit);
      const farAtLoss = isFar(fixes.filter(p => p.ts <= ts).at(-1)?.attributes, home);
      if ((next && next.state !== 'home') || end < ts + recheckMs || !closed(ts) || farAtLoss) return;
      if (used.some(t => t >= ts - 15 * minute && t <= ts + recheckMs)) return;
      if (houseGaps.some(t => t >= ts - 15 * minute && t <= ts)) return;

      const rows = await readRoom(connection, roomId, ts - maxBleAgeMs - 1000, end);
      const heardAt = (t: number) => {
        const row = rows.filter(p => p.ts <= t).at(-1);
        return !!row?.heard && t - row.ts <= maxBleAgeMs;
      };
      const moves = [
        ...used,
        ...fixes.filter(p => isFar(p.attributes, home)).map(p => p.ts),
        ...rows.filter(p => p.state === LANDING_AREA).map(p => p.ts),
      ];
      const stop = Math.min(end, ...moves.filter(t => t > ts));
      if (stop <= ts + recheckMs || !heardAt(ts) || !heardAt(ts + recheckMs)) return;

      const gap = [...houseGaps, ...gapTimes(rows, ['unavailable'])]
        .sort((a, b) => a - b)
        .find(t => t > ts && t <= stop && !rows.some(p => p.ts >= t && p.ts <= stop && p.heard && closed(p.ts)));
      const left = gap == null && moves.includes(stop);
      return { at: ts, until: gap ?? (left ? stop : limit), then: left ? 'left' : 'unknown', back: next?.ts };
    })
  );
  return found.filter(p => p != null);
}

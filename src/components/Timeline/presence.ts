import { CLOCK_TICK_MS } from '../../hooks/useNowMs';
import { createContext } from 'react';
import type { Connection } from 'home-assistant-js-websocket';
import type { HassEntity } from '../../types';
import type { readPersonHistory } from './personHistory';

type Person = Awaited<ReturnType<typeof readPersonHistory>>[number];
export type Presence = 'home' | 'away' | 'likely' | 'uncertain';

const quiet = ['unknown', 'unavailable', 'not_home', ''];

function heardIndoors(room: HassEntity | undefined, now: number) {
  if (!room || room.state === 'Landing' || quiet.includes(room.state)) return false;
  const age = now - Date.parse(room.last_updated ?? '');
  const { fresh_scanners } = room.attributes;
  return age >= -CLOCK_TICK_MS && age <= 90_000 && typeof fresh_scanners === 'number' && fresh_scanners >= 3;
}

/** Where the phone is now. Trips still need the door, so this never adds one to the timeline. */
export function currentPresence(person: Person, live: HassEntity | undefined, at: number, room?: HassEntity, door?: HassEntity): Presence {
  const latest = person.passages.at(-1);
  const signal = person.lastSignal;
  if (live?.state === 'home' && heardIndoors(room, at)) return 'home';
  // A new Wi-Fi edge can reach the dashboard before Recorder has persisted it.
  // Home Assistant resets last_changed at startup, so compare with the last row and not the last edge.
  if (!live || !latest || !signal || live.state !== signal.state || !(Date.parse(live.last_changed ?? '') <= person.recordedAt + 1))
    return 'uncertain';
  if (live.state === 'not_home' && room && ['unknown', 'not_home'].includes(room.state) && at - signal.ts >= 300_000) return 'away';
  if (!latest.source && latest.status === 'confirmed' && latest.confirmedAt != null && latest.confirmedAt <= at) {
    if (latest.direction === 'entered' && live.state === 'home') return 'home';
    if (latest.direction === 'left' && live.state === 'not_home') return 'away';
  }
  if (
    latest.source === 'return' &&
    live.state === 'home' &&
    door?.state === 'off' &&
    Date.parse(door.last_changed ?? '') <= (latest.closedAt ?? 0) + 1
  )
    return 'likely';
  return 'uncertain';
}

export const PresenceContext = createContext<{
  people: (Person & { current: Presence })[];
  at?: number;
  connection?: Connection;
  offline: boolean;
  setViewing: (open: boolean) => void;
} | null>(null);

import { CLOCK_TICK_MS } from '../../hooks/useNowMs';
import { createContext } from 'react';
import type { Connection } from 'home-assistant-js-websocket';
import type { HassEntity } from '../../types';
import type { readPersonHistory } from './personHistory';

type Person = Awaited<ReturnType<typeof readPersonHistory>>[number];
export type Presence = 'home' | 'away' | 'likely' | 'uncertain';

function sustainedIndoorSignal(room: HassEntity | undefined, door: HassEntity | undefined, now: number) {
  if (!room || !door || door.state !== 'off' || ['unknown', 'unavailable', 'not_home', 'Landing', ''].includes(room.state)) return false;
  const age = now - Date.parse(room.last_updated ?? '');
  const stableSince = Math.max(Date.parse(room.last_changed ?? ''), Date.parse(door.last_changed ?? ''));
  const { source, confidence, fresh_scanners } = room.attributes;
  return (
    age >= -CLOCK_TICK_MS &&
    age <= 90_000 &&
    now - stableSince >= 300_000 &&
    source === 'model' &&
    typeof confidence === 'number' &&
    confidence >= 0.8 &&
    typeof fresh_scanners === 'number' &&
    fresh_scanners >= 3
  );
}

export function currentPresence(person: Person, live: HassEntity | undefined, at: number, room?: HassEntity, door?: HassEntity): Presence {
  const latest = person.passages.at(-1);
  const signal = person.lastSignal;
  // A new Wi-Fi edge can reach the dashboard before Recorder has persisted it.
  // Home Assistant resets last_changed at startup, so compare with the last row and not the last edge.
  if (!live || !latest || !signal || live.state !== signal.state || !(Date.parse(live.last_changed ?? '') <= person.recordedAt + 1))
    return 'uncertain';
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
  if (live.state === 'home' && at - signal.ts >= 300_000 && sustainedIndoorSignal(room, door, at)) return 'likely';
  return 'uncertain';
}

export const PresenceContext = createContext<{
  people: (Person & { current: Presence })[];
  at?: number;
  connection?: Connection;
  offline: boolean;
  setViewing: (open: boolean) => void;
} | null>(null);

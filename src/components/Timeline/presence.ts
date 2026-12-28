import { CLOCK_TICK_MS } from '../../hooks/useNowMs';
import { createContext } from 'react';
import type { Connection } from 'home-assistant-js-websocket';
import type { HassEntity } from '../../types';
import { LANDING_AREA } from '../../home/eventDetail';
import type { HouseholdMember } from '../../home/household';
import { roomSensor, type readPersonHistory } from './personHistory';
import { indoors, isUnlock, maxBleAgeMs, maxLostMs } from './phoneLost';

type Person = Awaited<ReturnType<typeof readPersonHistory>>[number];
export type Presence = 'home' | 'away' | 'uncertain';

const minute = 60_000;

function heardIndoors(room: HassEntity | undefined, now: number) {
  if (!room || !indoors(room.state, room.attributes)) return false;
  const age = now - Date.parse(room.last_updated ?? '');
  return age >= -CLOCK_TICK_MS && age <= maxBleAgeMs;
}

/** Where the phone is now. Trips still need the door, so this never adds one to the timeline.
 * `far` is whether its GPS fix is clearly outside. */
export function currentPresence(
  person: Person,
  live: HassEntity | undefined,
  at: number,
  room?: HassEntity,
  far = false,
  door?: HassEntity,
  lock?: HassEntity
): Presence {
  const latest = person.passages.at(-1);
  const signal = person.lastSignal;
  if (live?.state === 'home' && heardIndoors(room, at)) return 'home';
  // A new Wi-Fi edge can reach the dashboard before Recorder has persisted it.
  // Home Assistant resets last_changed at startup, so compare with the last row and not the last edge.
  if (!live || !latest || !signal || live.state !== signal.state || !(Date.parse(live.last_changed ?? '') <= person.recordedAt + 1))
    return 'uncertain';
  if (live.state === 'not_home') {
    if (far) return 'away';
    const gone = at - signal.ts;
    const { lost } = person;
    if (lost && !lost.moved) {
      if (at >= lost.at + maxLostMs) return 'uncertain';
      if (door?.state !== 'on' && !isUnlock(lock?.state) && room?.state !== LANDING_AREA) {
        const closed = door?.state === 'off' && lock?.state === 'locked';
        return closed && (at < lost.until || heardIndoors(room, at)) ? 'home' : 'uncertain';
      }
    }
    // Behind a closed door a lost phone is still home. The contact can miss an opening, so only for a while.
    if (!lost && person.doorAt < signal.ts - 15 * minute && gone < 30 * minute) return 'home';
    if (gone >= 5 * minute && room && ['unknown', 'not_home'].includes(room.state)) return 'away';
  }
  if (live.state === 'home' && !far && at - Math.max(person.doorAt, signal.ts) >= 15 * minute) return 'home';
  if (!latest.source && latest.status === 'confirmed' && latest.confirmedAt != null && latest.confirmedAt <= at) {
    if (latest.direction === 'entered' && live.state === 'home') return 'home';
    if (latest.direction === 'left' && live.state === 'not_home') return 'away';
  }
  return 'uncertain';
}

/** A resident read from live states alone, for the seconds before their history has loaded. */
export function liveResident(member: HouseholdMember, live: HassEntity | undefined, door: HassEntity | undefined): Person {
  const ts = Date.parse(live?.last_changed ?? '') || 0;
  const direction = live?.state === 'home' ? 'entered' : live?.state === 'not_home' ? 'left' : 'unknown';
  return {
    id: member.personEntityId,
    name: member.name,
    passages: [{ openedAt: ts, confirmedAt: null, direction, status: 'uncertain', source: 'baseline' }],
    diagnostics: [],
    checks: new Map(),
    gpsId: member.gpsEntityId,
    roomId: roomSensor(member),
    // Live states cannot tell a phone lost indoors from an outage while away, so the closed door proves nothing here.
    doorAt: Math.max(ts, Date.parse(door?.last_changed ?? '') || 0),
    lastSignal: live && { ts, state: live.state },
    recordedAt: ts,
    lost: undefined,
  };
}

export const PresenceContext = createContext<{
  people: (Person & { current: Presence })[];
  at?: number;
  connection?: Connection;
  offline: boolean;
  setViewing: (open: boolean) => void;
} | null>(null);

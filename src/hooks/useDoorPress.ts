import { useEffect, useRef, useState } from 'react';
import type { HassEntities } from '../types';

/** Covers the slowest route to an open building door: a lost first command and the other route after it. */
const ANSWER_WAIT_MS = 6000;

export type DoorPhase = 'idle' | 'waiting' | 'open';

/** A building door reports `unlocking` only when its controller has answered on the bus. */
const isOpening = (entities: HassEntities, id: string) => ['unlocking', 'unlocked'].includes(entities?.[id]?.state);

/** What a building-door button shows: waiting from the press until the door answers, open while it does. */
export function useDoorPress(entities: HassEntities) {
  const [waiting, setWaiting] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );
  if (waiting && isOpening(entities, waiting)) setWaiting(null);

  const pressed = (id: string) => {
    setWaiting(id);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setWaiting(null), ANSWER_WAIT_MS);
  };
  const phase = (id: string): DoorPhase => (isOpening(entities, id) ? 'open' : waiting === id ? 'waiting' : 'idle');
  return { pressed, phase };
}

export const DOOR_ICON: Record<DoorPhase, string> = { idle: 'mdi:door-open', waiting: 'mdi:lock-clock', open: 'mdi:check' };

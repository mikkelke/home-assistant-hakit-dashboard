import { useEffect, useRef, useState } from 'react';
import type { HassEntities } from '../types';

/** Covers the slowest route to an open building door: a lost first command and the other route after it. */
const ANSWER_WAIT_MS = 6000;

const DOOR_ICON = { idle: 'mdi:door-open', waiting: 'mdi:lock-clock', answered: 'mdi:check' };

/** What a building door's button shows: waiting from the press until the door's controller answers on the bus, which
 * the lock reports as `unlocking`. A second press while it is still `unlocking` gives no new state change. */
export function useDoorPress(entities: HassEntities, id: string) {
  const [waiting, setWaiting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );
  const answered = ['unlocking', 'unlocked'].includes(entities?.[id]?.state);
  if (waiting && answered) setWaiting(false);

  const pressed = () => {
    setWaiting(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setWaiting(false), ANSWER_WAIT_MS);
  };
  const phase: keyof typeof DOOR_ICON = answered ? 'answered' : waiting ? 'waiting' : 'idle';
  return { pressed, phase, icon: DOOR_ICON[phase] };
}

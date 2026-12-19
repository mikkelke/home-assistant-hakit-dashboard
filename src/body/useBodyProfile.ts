import { useEffect, useState } from 'react';
import { useHass } from '@hakit/core';
import type { Connection } from 'home-assistant-js-websocket';
import { subscribeSystemData } from '../sensorMap/haSystemData';
import { BODY_PROFILE_KEY, parseBodyProfile, type BodyProfile } from './composition';

/** The `body_profile` system document: undefined until Home Assistant answers, null when it is missing, unreadable or
 * incomplete, so the cards that need it stay hidden. */
export function useBodyProfile(): BodyProfile | null | undefined {
  const connection = useHass(s => s.connection) as Connection | null;
  const [shown, setShown] = useState<{ connection: Connection; profile: BodyProfile | null } | null>(null);

  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    let stop: (() => void) | null = null;
    subscribeSystemData(connection, BODY_PROFILE_KEY, value => {
      if (!cancelled) setShown({ connection, profile: parseBodyProfile(value) });
    }).then(
      unsubscribe => (cancelled ? unsubscribe() : (stop = unsubscribe)),
      error => {
        console.warn('Body profile could not be read', error);
        if (!cancelled) setShown({ connection, profile: null });
      }
    );
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [connection]);

  return shown && shown.connection === connection ? shown.profile : undefined;
}

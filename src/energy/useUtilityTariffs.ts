import { useEffect, useMemo, useState } from 'react';
import { useHass } from '@hakit/core';
import type { Connection } from 'home-assistant-js-websocket';
import { UTILITY_METERS } from '../config/utilities';
import type { RawHistoryEntry } from '../utils/temperatureHistory';
import { utilityRate, type UtilityRate } from './utilities';

type RatesByEntity = Record<string, UtilityRate>;
type HistoryRow = RawHistoryEntry & { a?: Record<string, unknown> };

const HISTORY_WINDOW_MS = 90 * 86_400_000;

async function readRecordedTariffs(connection: Connection, ids: string[]): Promise<RatesByEntity> {
  const now = Date.now();
  const rows = await connection.sendMessagePromise<Record<string, HistoryRow[]>>({
    type: 'history/history_during_period',
    start_time: new Date(now - HISTORY_WINDOW_MS).toISOString(),
    end_time: new Date(now).toISOString(),
    entity_ids: ids,
    minimal_response: false,
    no_attributes: false,
    significant_changes_only: false,
  });
  const rates: RatesByEntity = {};
  for (const id of ids) {
    // Recorder returns the oldest entries first. Offline rows often lose provenance entirely.
    const history = rows[id] ?? [];
    for (let index = history.length - 1; index >= 0; index--) {
      const row = history[index];
      const rate = utilityRate(row.s ?? row.state, row.a ?? row.attributes, true);
      if (rate) {
        rates[id] = rate;
        break;
      }
    }
  }
  return rates;
}

/** Live rates win. While ista is unavailable, recover each price and its provenance from one recorder row. */
export function useUtilityTariffs(todayMs: number): (UtilityRate | null)[] {
  const connection = useHass(s => s.connection);
  const liveKey = useHass(s =>
    JSON.stringify(
      UTILITY_METERS.map(({ priceEntityId }) => {
        const entity = s.entities[priceEntityId];
        return utilityRate(entity?.state, entity?.attributes, false);
      })
    )
  );
  const live = useMemo(() => JSON.parse(liveKey) as (UtilityRate | null)[], [liveKey]);
  const missing = UTILITY_METERS.filter((_, index) => !live[index])
    .map(({ priceEntityId }) => priceEntityId)
    .join('|');
  const [recorded, setRecorded] = useState<{ connection: Connection; rates: RatesByEntity }>();

  useEffect(() => {
    if (!connection || !missing) return;
    let active = true;
    const ids = missing.split('|');
    const read = () => {
      void readRecordedTariffs(connection, ids).then(
        rates => {
          if (active) setRecorded({ connection, rates });
        },
        () => {
          if (active) setRecorded({ connection, rates: {} });
        }
      );
    };
    read();
    connection.addEventListener('ready', read);
    return () => {
      active = false;
      connection.removeEventListener('ready', read);
    };
  }, [connection, missing, todayMs]);

  const fallback = recorded?.connection === connection ? recorded?.rates : undefined;
  return UTILITY_METERS.map(({ priceEntityId }, index) => live[index] ?? fallback?.[priceEntityId] ?? null);
}

import { useEffect, useMemo, useState } from 'react';
import { useHass } from '@hakit/core';
import type { Connection } from 'home-assistant-js-websocket';
import { UTILITY_METERS } from '../config/utilities';
import type { RawHistoryEntry } from '../utils/temperatureHistory';
import { utilityTariff, type UtilityTariff } from './utilities';

type TariffsByEntity = Record<string, UtilityTariff>;
type HistoryRow = RawHistoryEntry & { a?: Record<string, unknown> };

const HISTORY_WINDOW_MS = 90 * 86_400_000;

async function readRecordedTariffs(connection: Connection, ids: string[]): Promise<TariffsByEntity> {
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
  const tariffs: TariffsByEntity = {};
  for (const id of ids) {
    // Recorder returns the oldest entries first. Offline rows often lose provenance entirely.
    const history = rows[id] ?? [];
    for (let index = history.length - 1; index >= 0; index--) {
      const row = history[index];
      const tariff = utilityTariff(row.a ?? row.attributes);
      if (tariff) {
        tariffs[id] = tariff;
        break;
      }
    }
  }
  return tariffs;
}

/** Live provenance wins. While ista is unavailable, use the last known source and its effective dates. */
export function useUtilityTariffs(todayMs: number): (UtilityTariff | null)[] {
  const connection = useHass(s => s.connection);
  const liveKey = useHass(s =>
    JSON.stringify(UTILITY_METERS.map(({ priceEntityId }) => utilityTariff(s.entities[priceEntityId]?.attributes)))
  );
  const live = useMemo(() => JSON.parse(liveKey) as (UtilityTariff | null)[], [liveKey]);
  const missing = UTILITY_METERS.filter((_, index) => !live[index])
    .map(({ priceEntityId }) => priceEntityId)
    .join('|');
  const [recorded, setRecorded] = useState<{ connection: Connection; tariffs: TariffsByEntity }>();

  useEffect(() => {
    if (!connection || !missing) return;
    let active = true;
    const ids = missing.split('|');
    const read = () => {
      void readRecordedTariffs(connection, ids).then(
        tariffs => {
          if (active) setRecorded({ connection, tariffs });
        },
        () => {
          if (active) setRecorded({ connection, tariffs: {} });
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

  const fallback = recorded?.connection === connection ? recorded?.tariffs : undefined;
  return UTILITY_METERS.map(({ priceEntityId }, index) => live[index] ?? fallback?.[priceEntityId] ?? null);
}

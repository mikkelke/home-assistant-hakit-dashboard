import { useEffect, useState } from 'react';
import { useHass } from '@hakit/core';
import { dedupeFetch } from './cache';
import { nextHomeDayStartMs } from './homeTime';
import { recordedDayPrices, type PricePointMs } from './priceTimeline';
import { useEnergyConfig } from './useEnergyConfig';
import { fetchStatistics } from './ws';

interface RequestResult {
  key: string;
  points: PricePointMs[];
  error: string | null;
}

/** Price-only query, independent of recorded consumption and today's appliance planning. */
export function useRecordedDayPrices(dayStartMs: number | null) {
  const connection = useHass(s => s.connection);
  const { config, loading: configLoading, error: configError } = useEnergyConfig();
  const priceStatId = config?.priceStatId;
  const [result, setResult] = useState<RequestResult | null>(null);
  const [retry, setRetry] = useState(0);
  const key = `recorded-day-prices:${priceStatId}:${dayStartMs}:${retry}`;

  useEffect(() => {
    if (!connection || dayStartMs == null || !priceStatId) return;
    let current = true;
    const endMs = nextHomeDayStartMs(dayStartMs);
    dedupeFetch(key, Date.now(), () =>
      fetchStatistics(connection, {
        startTimeIso: new Date(dayStartMs).toISOString(),
        endTimeIso: new Date(endMs).toISOString(),
        statisticIds: [priceStatId],
        period: 'hour',
        types: ['state'],
      }).then(response => recordedDayPrices(response[priceStatId] ?? [], dayStartMs))
    ).then(
      points => {
        if (current) setResult({ key, points, error: null });
      },
      () => {
        if (current) setResult({ key, points: [], error: 'Could not load recorded prices.' });
      }
    );
    return () => {
      current = false;
    };
  }, [connection, dayStartMs, priceStatId, key]);

  const selected = result?.key === key ? result : null;
  return {
    points: selected?.points ?? null,
    loading: dayStartMs != null && (configLoading || (!!priceStatId && selected == null)),
    error: selected?.error ?? null,
    unavailable: dayStartMs != null && !configLoading && (!priceStatId || configError != null),
    reload: () => setRetry(value => value + 1),
  };
}

import { useEffect, useMemo, useState } from 'react';
import { useHass } from '@hakit/core';
import type { Connection } from 'home-assistant-js-websocket';
import { fetchStatistics } from '../energy/ws';
import type { StatisticsResponse } from '../energy/types';
import {
  FAT_STAT,
  IMPEDANCE_STAT,
  LAST_MEASUREMENT_ENTITY,
  MUSCLE_STAT,
  WEIGHT_STAT,
  meanPoints,
  ownWeighings,
  weighingsFromStatistics,
  withLiveReading,
  type TrendPoint,
  type Weighing,
} from './weighings';

/** The imported history starts in May 2018. */
const HISTORY_START_ISO = '2018-01-01T00:00:00Z';
const CACHE_TTL_MS = 10 * 60_000;

interface Loaded {
  weighings: Weighing[];
  /** Imported skeletal muscle, kg. */
  muscleHistory: TrendPoint[];
}

let cached: { at: number; promise: Promise<Loaded> } | null = null;

function loadWeighings(conn: Connection): Promise<Loaded> {
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.promise;
  const promise = fetchStatistics(conn, {
    startTimeIso: HISTORY_START_ISO,
    statisticIds: [WEIGHT_STAT, FAT_STAT, IMPEDANCE_STAT, MUSCLE_STAT],
    period: 'hour',
    types: ['mean', 'min', 'max'],
  })
    .then((answer: StatisticsResponse) => ({
      weighings: weighingsFromStatistics(answer[WEIGHT_STAT] ?? [], answer[FAT_STAT] ?? [], answer[IMPEDANCE_STAT] ?? []),
      muscleHistory: meanPoints(answer[MUSCLE_STAT] ?? []),
    }))
    .catch(error => {
      cached = null;
      throw error;
    });
  cached = { at: Date.now(), promise };
  return promise;
}

const asNumber = (state: string | undefined): number | null => {
  const n = state == null ? NaN : Number(state);
  return Number.isFinite(n) ? n : null;
};

export type WeighingsState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; weighings: Weighing[]; muscleHistory: TrendPoint[] };

/** Mikkel's own weighings, oldest first, with the latest reading from the live sensors. */
export function useWeighings(): WeighingsState {
  const connection = useHass(s => s.connection) as Connection | null;
  const kgState = useHass(s => s.entities[WEIGHT_STAT]?.state);
  const fatState = useHass(s => s.entities[FAT_STAT]?.state);
  const ohmState = useHass(s => s.entities[IMPEDANCE_STAT]?.state);
  const atState = useHass(s => s.entities[LAST_MEASUREMENT_ENTITY]?.state);
  const [loaded, setLoaded] = useState<{ conn: Connection; data: Loaded | null } | null>(null);

  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    loadWeighings(connection).then(
      data => !cancelled && setLoaded({ conn: connection, data }),
      () => !cancelled && setLoaded({ conn: connection, data: null })
    );
    return () => {
      cancelled = true;
    };
  }, [connection]);

  return useMemo(() => {
    if (!loaded || loaded.conn !== connection) return { status: 'loading' };
    if (!loaded.data) return { status: 'error' };
    const kg = asNumber(kgState);
    const atMs = atState ? new Date(atState).getTime() : NaN;
    const live = kg != null && Number.isFinite(atMs) ? { ts: atMs, kg, fatPct: asNumber(fatState), ohm: asNumber(ohmState) } : null;
    const weighings = ownWeighings(withLiveReading(loaded.data.weighings, live));
    return { status: 'ready', weighings, muscleHistory: loaded.data.muscleHistory };
  }, [loaded, connection, kgState, fatState, ohmState, atState]);
}

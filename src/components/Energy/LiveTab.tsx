import { useMemo, useState } from 'react';
import { Icon } from '@iconify/react';
import { PRICE_FORECAST_ENTITY_ID } from '../../config/energy';
import { PLAN_APPLIANCES } from '../../config/plan';
import { useEnergyView, type EnergyConfig } from '../../energy';
import { readApplianceRun } from '../../energy/applianceRun';
import { formatHomeClock } from '../../energy/homeTime';
import { krValue, peakHoursFromTariffs, peakWindows } from '../../energy/planView';
import { assignPriceBands, PRICE_BAND_LABEL } from '../../energy/priceBands';
import { buildHourlyPrices } from '../../energy/priceTimeline';
import { flowNodes, groupRooms } from '../../energy/roomsView';
import { parseRawPoints } from '../../energy/useEnergyView';
import { readWatts, useLivePower } from '../../energy/useLivePower';
import { useRoomResolver } from '../../energy/useRoomResolver';
import { useTrackedEntities } from '../../hooks/useTrackedEntities';
import { FlowDiagram } from './FlowDiagram';
import './EnergyViews.css';

interface LiveTabProps {
  config: EnergyConfig;
  todayStartMs: number;
  nowMs: number;
}

const HOUR_MS = 3_600_000;
const MAX_TILES = 4;
const TILE_MIN_W = 5;

/** "2 h 40", "40 min". */
function untilLabel(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const m = minutes % 60;
  return m === 0 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 60)} h ${String(m).padStart(2, '0')}`;
}

function textAttr(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

interface Tile {
  key: string;
  icon: string;
  name: string;
  watts: number | null;
  room: string | null;
  chip: string | null;
  active: boolean;
}

/** Current power flow, prices and active appliances. Daily totals share the Usage day view. */
export function LiveTab({ config, todayStartMs, nowMs }: LiveTabProps) {
  const entities = useTrackedEntities();
  const { data: today, priceAttrs } = useEnergyView('day', todayStartMs);
  const { gridW, live } = useLivePower(config);
  const { areaOf, areas } = useRoomResolver();
  const [showLegend, setShowLegend] = useState(false);

  const forecast = entities[PRICE_FORECAST_ENTITY_ID]?.attributes.forecast;
  const banded = useMemo(
    () =>
      assignPriceBands(buildHourlyPrices(priceAttrs.rawToday, priceAttrs.rawTomorrow, priceAttrs.tomorrowValid, parseRawPoints(forecast))),
    [priceAttrs, forecast]
  );
  const nowHour = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
  const nowPoint = banded.find(point => point.ms === nowHour) ?? null;

  const busy = useMemo(
    () =>
      PLAN_APPLIANCES.map(appliance => ({
        appliance,
        run: readApplianceRun(entities[appliance.stateEntityId], appliance.etaFormat, nowMs),
      })).filter(({ run }) => run.status !== 'idle'),
    [entities, nowMs]
  );
  const runningAreas = useMemo(() => {
    const areaKeys = busy.map(({ appliance }) => areaOf(appliance.powerEntityId));
    return new Set(areaKeys.filter((key): key is string => key != null));
  }, [busy, areaOf]);
  const rooms = useMemo(
    () => groupRooms({ prefs: config.devices, areaOf, areas, devices: null, live, runningAreas }),
    [config.devices, areaOf, areas, live, runningAreas]
  );
  const nodes = useMemo(() => flowNodes(rooms.rooms, rooms.untracked.watts, gridW), [rooms, gridW]);

  const tariffs = config.priceEntityId ? entities[config.priceEntityId]?.attributes.tariffs : undefined;
  const peakHours = useMemo(() => peakHoursFromTariffs(tariffs), [tariffs]);
  const peak = peakWindows(nowMs, nowMs + 48 * HOUR_MS, peakHours)[0] ?? null;
  const peakChip = peak
    ? peak.startMs <= nowMs
      ? `peak until ${formatHomeClock(peak.endMs)}`
      : `peak in ${untilLabel(peak.startMs - nowMs)}`
    : null;

  const tiles = useMemo(() => {
    const out: Tile[] = busy.map(({ appliance, run }) => {
      const attrs = entities[appliance.stateEntityId]?.attributes ?? {};
      const programme = textAttr(attrs.programme_label) ?? textAttr(attrs.predicted_programme_label);
      const status = run.status === 'paused' ? 'paused' : run.etaMs != null ? `done ${formatHomeClock(run.etaMs)}` : 'running';
      const area = areaOf(appliance.powerEntityId);
      return {
        key: appliance.key,
        icon: appliance.icon,
        name: appliance.label,
        watts: readWatts(entities[appliance.powerEntityId]),
        room: area ? (areas[area]?.name ?? null) : null,
        chip: programme ? `${programme} · ${status}` : status,
        active: true,
      };
    });
    const appliancePower = new Set(PLAN_APPLIANCES.map(a => a.powerEntityId));
    const byStatId = new Map(config.devices.map(device => [device.statId, device]));
    const draws = (live?.devices ?? [])
      .flatMap(device => (device.children?.length ? device.children : [device]))
      .filter(device => device.watts >= TILE_MIN_W && !appliancePower.has(byStatId.get(device.statId)?.powerEntityId ?? ''))
      .sort((a, b) => b.watts - a.watts);
    for (const device of draws.slice(0, Math.max(0, MAX_TILES - out.length))) {
      const area = areaOf(device.statId);
      out.push({
        key: device.statId,
        icon: 'mdi:power-plug-outline',
        name: device.name,
        watts: device.watts,
        room: area ? (areas[area]?.name ?? null) : null,
        chip: null,
        active: false,
      });
    }
    return out;
  }, [busy, entities, live, areaOf, areas, config.devices]);

  return (
    <div className='plan-tab'>
      <div className='plan-card ev-live-metrics'>
        <div className='ev-live-metric'>
          <span className='plan-hero-label'>Power now</span>
          <strong>
            {gridW != null ? Math.round(gridW).toLocaleString('da-DK') : '—'} <small>W</small>
          </strong>
        </div>
        <div className='ev-live-metric'>
          <span className='plan-hero-label'>Price now</span>
          <strong>
            {nowPoint ? krValue(nowPoint.price) : '—'} <small>kr/kWh</small>
          </strong>
          {nowPoint && (
            <span className={`ev-live-band band--${nowPoint.band}`}>
              <i className='plan-dot' />
              {PRICE_BAND_LABEL[nowPoint.band]}
            </span>
          )}
        </div>
        <div className='ev-live-metric'>
          <span className='plan-hero-label'>Today so far</span>
          <strong>
            {today ? krValue(today.totals.costKr) : '—'} <small>kr</small>
          </strong>
          {today && <span className='plan-k'>{krValue(today.totals.kWh, 1)} kWh</span>}
        </div>
      </div>
      <div className='plan-card plan-card--chart'>
        <FlowDiagram gridW={gridW} nodes={nodes} />
      </div>
      <div className='plan-row-head'>
        <button
          type='button'
          className={`plan-chip plan-chip--tiny plan-chip--button plan-chip--ghost ${showLegend ? 'plan-chip--on' : ''}`}
          aria-expanded={showLegend}
          onClick={() => setShowLegend(value => !value)}
        >
          <Icon icon='mdi:information-outline' aria-hidden='true' />
          How to read it
        </button>
        {peakChip && (
          <span className='plan-chip plan-chip--tiny plan-chip--ghost'>
            <Icon icon='mdi:alert-outline' aria-hidden='true' />
            {peakChip}
          </span>
        )}
      </div>
      {showLegend && <p className='plan-note'>Line width is a room's share, dash speed its watts, a ring marks a running machine.</p>}

      {tiles.length > 0 && (
        <>
          <div className='plan-row-head'>
            <span>Active now</span>
            {busy.length > 0 && <span className='plan-chip plan-chip--ghost'>{busy.length} running</span>}
          </div>
          <div className='ev-grid2 ev-live-active'>
            {tiles.map(tile => (
              <div key={tile.key} className={`ev-tile${tile.active ? ' ev-tile--run' : ''}`}>
                <span className='ev-tile-top'>
                  <Icon icon={tile.icon} aria-hidden='true' />
                  <b>{tile.watts != null ? `${Math.round(tile.watts).toLocaleString('da-DK')} W` : '—'}</b>
                </span>
                <span className='ev-tile-name'>{tile.name}</span>
                <span className='plan-chips'>
                  {tile.room && <span className='plan-chip plan-chip--tiny plan-chip--ghost'>{tile.room}</span>}
                  {tile.chip && <span className='plan-chip plan-chip--tiny plan-chip--sky'>{tile.chip}</span>}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

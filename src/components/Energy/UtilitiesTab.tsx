import { useState } from 'react';
import { Icon } from '@iconify/react';
import { HOME_TIME_ZONE } from '../../config/plan';
import { UTILITY_METERS, type UtilityKind, type UtilityMeter } from '../../config/utilities';
import type { EnergyBar, Period } from '../../energy';
import { homeWallTime } from '../../energy/homeTime';
import { krValue, weekdayShort } from '../../energy/planView';
import {
  changePct,
  utilityCostsComplete,
  utilityKr,
  utilityTotal,
  yearEarlier,
  type UtilityRate,
  type UtilityUsage,
} from '../../energy/utilities';
import type { UseUtilitiesViewResult } from '../../energy/useUtilitiesView';
import { EnergyChart } from './EnergyChart';
import { StatsState } from './StatsState';

interface UtilitiesTabProps {
  period: Period;
  anchor: number;
  dataEndMs: number | null;
  todayMs: number;
  rates: readonly (UtilityRate | null)[];
  detailNotes: readonly (string | null)[];
  result: UseUtilitiesViewResult;
}

type Unit = 'amount' | 'kr';

const UNITS: readonly Unit[] = ['amount', 'kr'];

const pad = (n: number) => String(n).padStart(2, '0');

/** Kroner: with øre below 100 kr, whole above. */
const krText = (value: number) => (Math.abs(value) < 100 ? krValue(value) : Math.round(value).toLocaleString('da-DK'));

/** A meter's amount without its unit: water to the litre below 1 m³, heat to 0,1 kWh below 100 kWh. */
function amountNumber(meter: UtilityMeter, value: number): string {
  const digits = value === 0 ? 0 : meter.unit === 'kWh' ? (value < 100 ? 1 : 0) : value < 1 ? 3 : value < 10 ? 2 : 1;
  return krValue(value, digits);
}

const amountText = (meter: UtilityMeter, value: number) => `${amountNumber(meter, value)} ${meter.unit}`;

/** "07.10", home time. */
function dayMonth(ms: number): string {
  const { day, month } = homeWallTime(ms);
  return `${pad(day)}.${pad(month)}`;
}

/** "Oct 2026", home time. */
function monthYear(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: HOME_TIME_ZONE });
}

function ChangeChip({ change, suffix = '', tiny = false }: { change: number; suffix?: string; tiny?: boolean }) {
  return (
    <span className={`plan-chip plan-chip--ghost ${tiny ? 'plan-chip--tiny' : ''}`}>
      <Icon icon={change <= 0 ? 'mdi:trending-down' : 'mdi:trending-up'} aria-hidden='true' />
      {change > 0 ? '+' : ''}
      {change} %{suffix}
    </span>
  );
}

interface MeterTileProps {
  meter: UtilityMeter;
  usage: UtilityUsage | null;
  /** The same span last year, in `unit`. */
  before: number | null;
  unit: Unit;
  selected: boolean;
  onSelect: () => void;
}

/** One meter's use over the period, in the chosen unit, with the other unit and the change against last year. */
function MeterTile({ meter, usage, before, unit, selected, onSelect }: MeterTileProps) {
  const value = usage ? (unit === 'kr' ? usage.kr : usage.amount) : null;
  const other = usage ? (unit === 'kr' ? amountText(meter, usage.amount) : usage.kr != null ? `${krText(usage.kr)} kr` : null) : null;
  const change = changePct(unit === 'kr' && !usage?.costComplete ? null : value, before);
  return (
    <button
      type='button'
      className={`ev-tile ev-meter meter--${meter.kind} ${selected ? 'ev-tile--on' : ''}`}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <span className='ev-tile-top'>
        <Icon icon={meter.icon} aria-hidden='true' />
        {value == null ? (
          <b>—</b>
        ) : (
          <b>
            {unit === 'kr' ? krText(value) : amountNumber(meter, value)}
            <small className='plan-dim'> {unit === 'kr' ? 'kr' : meter.unit}</small>
          </b>
        )}
      </span>
      <span className='ev-tile-name'>{meter.name}</span>
      <span className='plan-chips'>
        {other && <span className='plan-chip plan-chip--tiny plan-chip--ghost'>{other}</span>}
        {usage?.kr != null && !usage.costComplete && <span className='plan-chip plan-chip--tiny plan-chip--ghost'>Partial cost</span>}
        {change != null && <ChangeChip change={change} tiny />}
      </span>
    </button>
  );
}

function PriceStat({
  meter,
  rate,
  approximate,
  lastKnown,
}: {
  meter: UtilityMeter;
  rate: UtilityRate | null;
  approximate: boolean;
  lastKnown: boolean;
}) {
  return (
    <div className={`ev-stat ev-meter meter--${meter.kind}`}>
      <small>{meter.name}</small>
      <b>{rate ? `${approximate ? '≈ ' : ''}${krValue(rate.kr, meter.unit === 'kWh' ? 3 : 2)}` : '—'}</b>
      <span>kr/{meter.unit}</span>
      {lastKnown && <span>Last known</span>}
    </div>
  );
}

/** Water and district heat for the same dates as electricity, with a shorter span when readings lag. */
export default function UtilitiesTab({
  period,
  anchor,
  dataEndMs,
  todayMs,
  rates,
  detailNotes,
  result: { data, refreshing, error, reload },
}: UtilitiesTabProps) {
  const [kind, setKind] = useState<UtilityKind>('cold_water');
  const [unit, setUnit] = useState<Unit>('amount');
  const [selection, setSelection] = useState<{ key: string; ms: number } | null>(null);
  const [showNote, setShowNote] = useState(false);

  const rateStatus = rates.map(rate => {
    const end = rate?.tariff?.endMs;
    const pastStatement = rate?.tariff?.source === 'settled' && end != null && end <= todayMs;
    return {
      approximate: rate?.tariff?.source === 'estimate' || pastStatement,
      lastKnown: !!rate?.recorded || pastStatement,
    };
  });
  const anyLastKnown = rateStatus.some(status => status.lastKnown);
  const allLastKnown = anyLastKnown && !rates.some((rate, index) => rate && !rateStatus[index].lastKnown);
  const anyEstimate = rateStatus.some(status => status.approximate);
  const view = data?.view ?? null;
  const hasReadings = view?.meters.some(meter => meter.bars.length > 0) ?? false;
  const pending = dataEndMs != null && dataEndMs <= anchor;
  // Without a reading date there is no equivalent data cutoff for last year.
  const lastYear = dataEndMs != null ? (data?.lastYear ?? null) : null;
  const meter = UTILITY_METERS.find(candidate => candidate.kind === kind) ?? UTILITY_METERS[0];
  const usage = view?.meters.find(candidate => candidate.kind === kind) ?? null;
  const totalChange = changePct(utilityKr(view), utilityKr(lastYear));

  const chartKey = `${period}:${anchor}:${kind}`;
  const selected = selection?.key === chartKey ? (usage?.bars.find(bar => bar.startMs === selection.ms) ?? null) : null;
  const selectedValue = selected && (unit === 'kr' ? selected.kr : selected.amount);
  const selectedBefore =
    selected &&
    lastYear?.meters.find(candidate => candidate.kind === kind)?.bars.find(bar => bar.startMs === yearEarlier(period, selected.startMs));
  const selectedChange = selectedBefore
    ? changePct(selectedValue ?? null, unit === 'kr' ? selectedBefore.kr : selectedBefore.amount)
    : null;

  const bars: EnergyBar[] = (usage?.bars ?? [])
    .filter(bar => unit !== 'kr' || bar.kr != null)
    .map(bar => ({
      startMs: bar.startMs,
      endMs: bar.endMs,
      kWh: bar.amount,
      costKr: bar.kr ?? 0,
      price: null,
      level: 'unknown',
      partial: bar.partial,
    }));

  const selectMeter = (next: UtilityKind) => {
    setKind(next);
    setSelection(null);
  };

  return (
    <>
      <div className='plan-hero'>
        <div className='plan-hero-main'>
          <span className='plan-hero-label'>
            Meter detail
            {refreshing && <i className='ev-live-dot ev-updating' aria-label='updating' />}
          </span>
          {view && hasReadings && !utilityCostsComplete(view) && (
            <span className='plan-note'>Some readings or tariff records are missing.</span>
          )}
        </div>
        <div className='plan-hero-side'>
          <span className='plan-toggle' role='group' aria-label='Unit'>
            {UNITS.map(option => (
              <button
                key={option}
                type='button'
                aria-pressed={unit === option}
                className={unit === option ? 'plan-toggle-on' : ''}
                onClick={() => setUnit(option)}
              >
                {option === 'kr' ? 'kr' : meter.unit}
              </button>
            ))}
          </span>
          {totalChange != null && <ChangeChip change={totalChange} suffix=' vs last year' />}
        </div>
      </div>

      <div className='ev-grid3'>
        {UTILITY_METERS.map(candidate => (
          <MeterTile
            key={candidate.kind}
            meter={candidate}
            usage={view?.meters.find(item => item.kind === candidate.kind && item.bars.length > 0) ?? null}
            before={utilityTotal(lastYear, candidate.kind, unit)}
            unit={unit}
            selected={candidate.kind === kind}
            onSelect={() => selectMeter(candidate.kind)}
          />
        ))}
      </div>

      {!view && !pending && (
        <div className='plan-card plan-card--chart'>
          <StatsState error={error} onRetry={reload} />
        </div>
      )}
      {pending && <p className='plan-note'>ista has not delivered readings for these dates yet.</p>}
      {view && !pending && !hasReadings && <p className='plan-note'>No meter readings for this period.</p>}
      {view &&
        hasReadings &&
        period !== 'day' &&
        (bars.length > 0 ? (
          <div className={`plan-card plan-card--chart ev-meter meter--${kind}`}>
            <EnergyChart
              bars={bars}
              rangeStartMs={view.startMs}
              rangeEndMs={view.endMs}
              period={period}
              unit={unit === 'kr' ? 'kr' : 'kwh'}
              amountUnit={meter.unit}
              nowMs={view.dataEndMs}
              nowLabel={null}
              selectedMs={selected ? selected.startMs : null}
              onSelect={ms => setSelection(current => (current?.key === chartKey && current.ms === ms ? null : { key: chartKey, ms }))}
            />
          </div>
        ) : (
          <p className='plan-note'>
            No {unit === 'kr' ? 'cost records' : 'readings'} for {meter.name.toLowerCase()} in this period.
          </p>
        ))}

      {selected && (
        <div className='plan-chips plan-legend'>
          <span className={`plan-chip plan-chip--band meter--${kind}`}>
            <i className='plan-dot' />
            {period === 'year' ? monthYear(selected.startMs) : `${weekdayShort(selected.startMs)} ${dayMonth(selected.startMs)}`}
          </span>
          <span className='plan-chip plan-chip--ghost'>
            {selectedValue == null ? '—' : unit === 'kr' ? `${krText(selectedValue)} kr` : amountText(meter, selectedValue)}
          </span>
          {selectedChange != null && <ChangeChip change={selectedChange} suffix=' vs last year' />}
        </div>
      )}

      <div className='plan-row-head'>
        <span>{allLastKnown ? 'Last known unit prices' : anyLastKnown ? 'Unit prices' : 'Current unit prices'}</span>
        <button
          type='button'
          className={`plan-chip plan-chip--tiny plan-chip--ghost plan-chip--button ${showNote ? 'plan-chip--on' : ''}`}
          aria-expanded={showNote}
          aria-label='About these numbers'
          onClick={() => setShowNote(value => !value)}
        >
          <Icon icon='mdi:information-outline' aria-hidden='true' />
        </button>
      </div>
      {showNote && (
        <p className='plan-note'>
          {detailNotes.filter(Boolean).join(' ')}
          {' Fixed water and heat charges are excluded.'}
          {anyEstimate && ' ≈ marks an estimate.'}
          {period === 'year' && ' This view uses January–December. ista statements run December–November.'}
        </p>
      )}
      <div className='ev-grid3'>
        {UTILITY_METERS.map((candidate, index) => (
          <PriceStat
            key={candidate.kind}
            meter={candidate}
            rate={rates[index]}
            approximate={rateStatus[index].approximate}
            lastKnown={!allLastKnown && rateStatus[index].lastKnown}
          />
        ))}
      </div>
    </>
  );
}

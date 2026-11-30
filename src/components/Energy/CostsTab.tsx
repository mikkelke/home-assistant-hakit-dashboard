import { useMemo } from 'react';
import { Icon } from '@iconify/react';
import { useHass } from '@hakit/core';
import { UTILITY_METERS } from '../../config/utilities';
import { assembleBill, useEnergyView, type Period } from '../../energy';
import { homeWallTime } from '../../energy/homeTime';
import { HOME_CALENDAR, labelFor, nextDisabled, periodDateLabel } from '../../energy/period';
import { krValue } from '../../energy/planView';
import { utilityCostsComplete, utilityDataEndMs, utilityEstimateBasis, utilityTailEstimate } from '../../energy/utilities';
import { useUtilitiesView, useUtilityDailyBasis } from '../../energy/useUtilitiesView';
import { useUtilityTariffs } from '../../energy/useUtilityTariffs';
import { BillTab } from './BillTab';
import type { CostsSource } from './energyTab';
import { PeriodPicker } from './PeriodPicker';
import UtilitiesTab from './UtilitiesTab';
import './CostsTab.css';

interface CostsTabProps {
  nowMs: number;
  period: Period;
  anchor: number | null;
  source: CostsSource;
  onPeriodChange: (period: Period) => void;
  onAnchorChange: (anchor: number | null) => void;
  onSourceChange: (source: CostsSource) => void;
}

// labelFor reads device-local dates. Give it the house calendar's dates, not the viewer's date.
function labelDate(ms: number): number {
  const { year, month, day } = homeWallTime(ms);
  return new Date(year, month - 1, day).getTime();
}

function shortDate(ms: number): string {
  const { day, month } = homeWallTime(ms);
  return `${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}`;
}

interface SourceCardProps {
  name: string;
  icon: string;
  cost: number | null;
  notes: readonly (string | null)[];
  approximate?: boolean;
  selected: boolean;
  onSelect: () => void;
}

function SourceCard({ name, icon, cost, notes, approximate, selected, onSelect }: SourceCardProps) {
  return (
    <button type='button' className={`costs-source ${selected ? 'costs-source--selected' : ''}`} aria-pressed={selected} onClick={onSelect}>
      <span className='costs-source-name'>
        <Icon icon={icon} aria-hidden='true' />
        {name}
      </span>
      <span className='costs-source-value'>
        {cost == null ? '—' : `${approximate ? '≈ ' : ''}${krValue(cost, approximate ? 0 : 2)} kr`}
      </span>
      {notes.map(
        note =>
          note && (
            <span key={note} className='costs-source-note'>
              {note}
            </span>
          )
      )}
    </button>
  );
}

export default function CostsTab({ nowMs, period, anchor, source, onPeriodChange, onAnchorChange, onSourceChange }: CostsTabProps) {
  const latest = HOME_CALENDAR.startOf(period, nowMs);
  const start = anchor ?? latest;
  const end = HOME_CALENDAR.step(period, start, 1);
  const today = HOME_CALENDAR.startOf('day', nowMs);
  const readingDates = useHass(s => UTILITY_METERS.map(meter => s.entities[meter.entityId]?.attributes?.reading_date ?? '').join('|'));
  const tariffs = useUtilityTariffs(today);
  const reportedEnd = utilityDataEndMs(readingDates.split('|'));
  const baseline = useUtilityDailyBasis(today, reportedEnd);
  const dataEnd = reportedEnd ?? baseline?.dataEndMs ?? null;
  const electricity = useEnergyView(period, start, HOME_CALENDAR);
  const utilities = useUtilitiesView(period, start, dataEnd);
  const bill = useMemo(() => (electricity.data?.bars.length ? assembleBill(electricity.data, nowMs) : null), [electricity.data, nowMs]);
  const utilityView = utilities.data?.view ?? null;
  const utilityCost = utilityView?.kr ?? null;
  const tail = utilityTailEstimate(utilityView, baseline, dataEnd, nowMs);
  const estimate = utilityEstimateBasis(utilityView, tariffs, tail ? (baseline?.dataEndMs ?? null) : null);

  const electricityNote = bill
    ? period === 'day' || period === 'week'
      ? 'Includes allocated fixed fees'
      : 'Includes fixed fees'
    : electricity.error
      ? 'Costs unavailable'
      : electricity.loading
        ? 'Loading electricity costs'
        : 'No costs recorded';

  let utilityNote = 'Loading meter data';
  if (dataEnd != null && dataEnd <= start) utilityNote = `Readings pending · data to ${shortDate(dataEnd - 1)}`;
  else if (utilities.error) utilityNote = 'Meter data unavailable';
  else if (utilityView) {
    if (utilityCost == null) utilityNote = 'No costs recorded';
    else if (!utilityCostsComplete(utilityView)) utilityNote = 'Partial meter costs';
    else utilityNote = 'Metered use · excludes fixed charges';
    if (utilityCost != null && dataEnd != null && dataEnd < end) utilityNote += ` · data to ${shortDate(dataEnd - 1)}`;
  }

  const readingBasis =
    tail && dataEnd != null
      ? `Readings to ${shortDate(dataEnd - 1)} · ${tail.days} ${tail.days === 1 ? 'day' : 'days'} of estimated usage`
      : null;
  const tariffBasis =
    estimate === 'estimated'
      ? 'Includes estimated tariffs'
      : estimate === 'possible'
        ? 'May include estimated tariffs'
        : estimate === 'unavailable'
          ? 'Tariff status unavailable'
          : null;
  if (tail) utilityNote = `Based on ${tail.sampleDays} measured days · excludes fixed charges`;
  const date = labelDate(start);
  const defaultLabel = labelFor(period, date, labelDate(today));
  const dateLabel = periodDateLabel(period, date);
  const label =
    period === 'day' && (defaultLabel === 'Today' || defaultLabel === 'Yesterday') ? `${defaultLabel} · ${dateLabel}` : dateLabel;
  const isNextDisabled = nextDisabled(period, start, nowMs, HOME_CALENDAR);
  const step = (direction: 1 | -1) => {
    if (direction === 1 && isNextDisabled) return;
    const next = HOME_CALENDAR.step(period, start, direction);
    onAnchorChange(next === latest ? null : next);
  };

  return (
    <div className='plan-tab'>
      <PeriodPicker
        period={period}
        anchorStartMs={start}
        todayStartMs={today}
        onPeriodChange={onPeriodChange}
        onStep={step}
        nextStepDisabled={isNextDisabled}
        onForceReload={() => {
          electricity.forceReload();
          utilities.reload();
        }}
        label={label}
      />

      <div className='costs-sources' role='group' aria-label='Cost source'>
        <SourceCard
          name='Electricity'
          icon='mdi:flash-outline'
          cost={bill?.totalKr ?? null}
          notes={[electricityNote]}
          selected={source === 'electricity'}
          onSelect={() => onSourceChange('electricity')}
        />
        <SourceCard
          name='Water & heat'
          icon='mdi:water-boiler'
          cost={tail?.kr ?? utilityCost}
          approximate={!!tail || estimate === 'estimated' || estimate === 'possible'}
          notes={[utilityNote, readingBasis, tariffBasis]}
          selected={source === 'utilities'}
          onSelect={() => onSourceChange('utilities')}
        />
      </div>

      {source === 'electricity' && <BillTab nowMs={nowMs} period={period} anchor={start} result={electricity} bill={bill} />}

      <section className='costs-details' aria-label='Water and heat details' hidden={source !== 'utilities'}>
        <UtilitiesTab period={period} anchor={start} dataEndMs={dataEnd} result={utilities} />
      </section>
    </div>
  );
}

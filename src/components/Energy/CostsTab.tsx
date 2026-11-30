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
  status: string;
  approximate?: boolean;
  selected: boolean;
  onSelect: () => void;
}

function SourceCard({ name, icon, cost, status, approximate, selected, onSelect }: SourceCardProps) {
  return (
    <button type='button' className={`costs-source ${selected ? 'costs-source--selected' : ''}`} aria-pressed={selected} onClick={onSelect}>
      <span className='costs-source-name'>
        <Icon icon={icon} aria-hidden='true' />
        {name}
      </span>
      <span className='costs-source-value'>
        {cost == null ? '—' : `${approximate ? '≈ ' : ''}${krValue(cost, approximate ? 0 : 2)} kr`}
      </span>
      {cost == null && <span className='costs-source-note'>{status}</span>}
    </button>
  );
}

export default function CostsTab({ nowMs, period, anchor, source, onPeriodChange, onAnchorChange, onSourceChange }: CostsTabProps) {
  const latest = HOME_CALENDAR.startOf(period, nowMs);
  const start = anchor ?? latest;
  const end = HOME_CALENDAR.step(period, start, 1);
  const today = HOME_CALENDAR.startOf('day', nowMs);
  const readingDates = useHass(s => UTILITY_METERS.map(meter => s.entities[meter.entityId]?.attributes?.reading_date ?? '').join('|'));
  const rates = useUtilityTariffs(today);
  const reportedEnd = utilityDataEndMs(readingDates.split('|'));
  const baseline = useUtilityDailyBasis(today, reportedEnd);
  const dataEnd = reportedEnd ?? baseline?.dataEndMs ?? null;
  const electricity = useEnergyView(period, start, HOME_CALENDAR);
  const utilities = useUtilitiesView(period, start, dataEnd);
  const bill = useMemo(() => (electricity.data?.bars.length ? assembleBill(electricity.data, nowMs) : null), [electricity.data, nowMs]);
  const utilityView = utilities.data?.view ?? null;
  const utilityCost = utilityView?.kr ?? null;
  const tail = utilityTailEstimate(utilityView, baseline, dataEnd, nowMs);
  const estimate = utilityEstimateBasis(
    utilityView,
    rates.map(rate => rate?.tariff ?? null),
    tail ? (baseline?.dataEndMs ?? null) : null
  );

  const electricityStatus = electricity.error
    ? 'Costs unavailable'
    : electricity.loading
      ? 'Loading electricity costs'
      : 'No costs recorded';
  const utilitiesPending = dataEnd != null && dataEnd <= start;
  const utilityStatus = utilitiesPending
    ? 'Readings pending'
    : utilities.error
      ? 'Meter data unavailable'
      : utilityView
        ? 'No costs recorded'
        : 'Loading meter data';

  const readingCutoff = dataEnd != null && dataEnd < end ? `Readings to ${shortDate(dataEnd - 1)}.` : null;
  const estimatedUsage = tail
    ? `${tail.days} ${tail.days === 1 ? 'day' : 'days'} of estimated usage, based on ${tail.sampleDays} measured days.`
    : null;
  const tariffBasis =
    estimate === 'estimated'
      ? 'Includes estimated tariffs.'
      : estimate === 'possible'
        ? 'May include estimated tariffs.'
        : estimate === 'unavailable'
          ? 'Tariff status unavailable.'
          : null;
  const detailNotes = [
    readingCutoff,
    estimatedUsage,
    tariffBasis,
    utilityView && utilityCost != null && !utilityCostsComplete(utilityView) ? 'Some cost records are missing.' : null,
  ];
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
          status={electricityStatus}
          selected={source === 'electricity'}
          onSelect={() => onSourceChange('electricity')}
        />
        <SourceCard
          name='Water & heat'
          icon='mdi:water-boiler'
          cost={tail?.kr ?? utilityCost}
          approximate={!!tail || estimate === 'estimated' || estimate === 'possible'}
          status={utilityStatus}
          selected={source === 'utilities'}
          onSelect={() => onSourceChange('utilities')}
        />
      </div>

      {source === 'electricity' && <BillTab nowMs={nowMs} period={period} anchor={start} result={electricity} bill={bill} />}

      <section className='costs-details' aria-label='Water and heat details' hidden={source !== 'utilities'}>
        <UtilitiesTab
          period={period}
          anchor={start}
          dataEndMs={dataEnd}
          todayMs={today}
          rates={rates}
          detailNotes={detailNotes}
          result={utilities}
        />
      </section>
    </div>
  );
}

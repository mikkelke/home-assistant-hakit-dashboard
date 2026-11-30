import { useMemo, useState } from 'react';
import { Icon } from '@iconify/react';
import { HOME_TIME_ZONE, type PlanApplianceKey } from '../../config/plan';
import { homeDayStartMs, nextHomeDayStartMs } from '../../energy/homeTime';
import { HOME_CALENDAR, hoursInRange } from '../../energy/period';
import { assignPriceBands, PRICE_BAND_LABEL, PRICE_BANDS } from '../../energy/priceBands';
import { useAppliancePlans } from '../../energy/useAppliancePlans';
import { useRecordedDayPrices } from '../../energy/useRecordedDayPrices';
import { krValue } from '../../energy/planView';
import { AppliancePlanSheet } from './AppliancePlanSheet';
import { CheapestHero } from './CheapestHero';
import { PriceCurve48 } from './PriceCurve48';
import { RunLaterCard } from './RunLaterCard';
import { StatsState } from './StatsState';
import { WeekAhead } from './WeekAhead';
import './PeriodPicker.css';
import './PlanTab.css';

const dayLabel = new Intl.DateTimeFormat('en-GB', {
  timeZone: HOME_TIME_ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** Start advice per appliance, today's and tomorrow's prices, and the week ahead. */
export function PlanTab() {
  const { nowMs, timeline, cheapest, tomorrowValid, peakHours, profilesError, appliances, setWithDryer } = useAppliancePlans();
  const banded = useMemo(() => assignPriceBands(timeline), [timeline]);
  const [openKey, setOpenKey] = useState<PlanApplianceKey | null>(null);
  const [showBandInfo, setShowBandInfo] = useState(false);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const today = homeDayStartMs(nowMs);
  const dayStart = selectedDay ?? today;
  const recordedDay = selectedDay != null ? { startMs: selectedDay, label: dayLabel.format(selectedDay) } : undefined;
  const history = useRecordedDayPrices(selectedDay);
  const recordedHourCount = hoursInRange(dayStart, nextHomeDayStartMs(dayStart));
  const recordedBands = useMemo(() => (history.points ? assignPriceBands(history.points) : []), [history.points]);
  const hasLivePrices = timeline.length > 0;
  const stepDay = (delta: -1 | 1) => {
    const next = HOME_CALENDAR.step('day', dayStart, delta);
    setSelectedDay(next >= today ? null : next);
  };

  const savings = appliances.flatMap(a => (a.run.status === 'idle' && a.plan?.savingKr != null ? [a.plan.savingKr] : []));
  const open = appliances.find(a => a.config.key === openKey) ?? null;

  return (
    <div className='plan-tab'>
      {hasLivePrices && (
        <>
          <div className='plan-row-head'>
            <span>When to run</span>
            {savings.length > 1 && (
              <span className='plan-chip band--cheap plan-chip--band'>
                Save {krValue(savings.reduce((sum, saving) => sum + saving, 0))} kr total
              </span>
            )}
            {profilesError && (
              <span className='plan-chip plan-chip--ghost'>
                <Icon icon='mdi:chart-timeline-variant' aria-hidden='true' />
                no run profiles
              </span>
            )}
          </div>
          <div className='plan-stack'>
            {appliances
              .filter(appliance => appliance.config.planned)
              .map(appliance => (
                <RunLaterCard
                  key={appliance.config.key}
                  appliance={appliance}
                  nowMs={nowMs}
                  onOpen={() => setOpenKey(appliance.config.key)}
                  onToggleDryer={() => setWithDryer(!appliance.withDryer)}
                />
              ))}
          </div>
        </>
      )}

      <div className='plan-row-head'>
        <span>Electricity prices</span>
        {recordedDay && (
          <button
            type='button'
            className='plan-chip plan-chip--ghost plan-chip--button plan-price-today'
            onClick={() => setSelectedDay(null)}
          >
            Today
          </button>
        )}
      </div>
      <div className='period-picker-nav' role='group' aria-label='Electricity price date'>
        <button type='button' className='period-picker-nav-btn' aria-label='Previous day' onClick={() => stepDay(-1)}>
          <Icon icon='mdi:chevron-left' aria-hidden='true' />
        </button>
        <span className='period-picker-label' aria-live='polite'>
          {recordedDay?.label ?? 'Today'}
        </span>
        <button type='button' className='period-picker-nav-btn' aria-label='Next day' disabled={!recordedDay} onClick={() => stepDay(1)}>
          <Icon icon='mdi:chevron-right' aria-hidden='true' />
        </button>
      </div>

      {!recordedDay && hasLivePrices && <CheapestHero cheapest={cheapest} banded={banded} nowMs={nowMs} tomorrowValid={tomorrowValid} />}

      <div className='plan-card plan-card--chart' aria-busy={recordedDay != null && history.loading}>
        {recordedDay ? (
          history.loading || history.error ? (
            <StatsState error={history.error} onRetry={history.reload} />
          ) : recordedBands.length > 0 ? (
            <PriceCurve48 key={dayStart} banded={recordedBands} nowMs={nowMs} cheapest={null} peakHours={null} recordedDay={recordedDay} />
          ) : (
            <p className='plan-empty'>{history.unavailable ? 'Price history is unavailable.' : 'No recorded prices for this day.'}</p>
          )
        ) : hasLivePrices ? (
          <PriceCurve48 key='live' banded={banded} nowMs={nowMs} cheapest={cheapest} peakHours={peakHours} />
        ) : (
          <p className='plan-empty'>No electricity prices right now.</p>
        )}
      </div>
      {recordedDay && recordedBands.length > 0 && recordedBands.length < recordedHourCount && (
        <p className='plan-note'>
          Recorded prices for {recordedBands.length} of {recordedHourCount} hours.
        </p>
      )}

      <div className='plan-chips plan-legend'>
        <span className='plan-chip plan-chip--tiny plan-chip--strip'>
          {PRICE_BANDS.map(band => (
            <span key={band} className={`plan-legend-item band--${band}`}>
              <i className='plan-dot' />
              {PRICE_BAND_LABEL[band]}
            </span>
          ))}
        </span>
        <button
          type='button'
          className={`plan-chip plan-chip--tiny plan-chip--ghost plan-chip--button ${showBandInfo ? 'plan-chip--on' : ''}`}
          aria-expanded={showBandInfo}
          onClick={() => setShowBandInfo(value => !value)}
        >
          <Icon icon='mdi:information-outline' aria-hidden='true' />
          Price bands
        </button>
      </div>
      {showBandInfo && <p className='plan-note'>Colours rank prices within each day.{!recordedDay && ' Hatched bars are forecasts.'}</p>}

      {!recordedDay && <WeekAhead timeline={timeline} nowMs={nowMs} />}

      {open && open.programme && (
        <AppliancePlanSheet
          appliance={open}
          timeline={timeline}
          nowMs={nowMs}
          onToggleDryer={() => setWithDryer(!open.withDryer)}
          onClose={() => setOpenKey(null)}
        />
      )}
    </div>
  );
}

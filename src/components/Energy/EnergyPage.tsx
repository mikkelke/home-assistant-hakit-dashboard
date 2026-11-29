import { lazy, memo, useEffect, useMemo, useState, type TouchEvent } from 'react';
import { Icon } from '@iconify/react';
import type { PlanApplianceKey } from '../../config/plan';
import { useEnergyConfig, type Period } from '../../energy';
import { nextDisabled, startOfLocalDay, startOfPeriod, stepAnchor } from '../../energy/period';
import { useSwipeToClose } from '../../hooks';
import { buildHistoryUrlWithHash, getAccessibleHistoryWindow, replaceHistoryState, ROUTE_ADOPTED_EVENT } from '../../utils/navigation';
import { LazyBoundary } from '../Lazy/LazyBoundary';
import { EnergyTabs } from './EnergyTabs';
import { LiveTab } from './LiveTab';
import { costsSourceFromHash, energyHash, energyTabFromHash, type CostsSource, type EnergyTab } from './energyTab';
import { PlanTab } from './PlanTab';
import { RoomsTab } from './RoomsTab';
import { StatsState } from './StatsState';
import { UsageTab } from './UsageTab';
import './EnergyPage.css';

const CostsTab = lazy(() => import('./CostsTab'));

interface EnergyPageProps {
  onClose: () => void;
  onTabHashWritten?: (hash: string) => void;
}

function currentEnergyHash(): string {
  return getAccessibleHistoryWindow()?.location.hash ?? '';
}

function EnergyPageView({ onClose, onTabHashWritten }: EnergyPageProps) {
  const [tab, setTab] = useState<EnergyTab>(() => energyTabFromHash(currentEnergyHash()));
  const [costsSource, setCostsSource] = useState(() => costsSourceFromHash(currentEnergyHash()));
  const [costsPeriod, setCostsPeriod] = useState<Period>('month');
  const [costsAnchor, setCostsAnchor] = useState<number | null>(null);
  const [requestedAppliance, setRequestedAppliance] = useState<PlanApplianceKey | null>(null);
  const [period, setPeriod] = useState<Period>('day');
  const [anchorStartMs, setAnchorStartMs] = useState(() => startOfLocalDay(Date.now()));
  // Clock-in-state (purity lint forbids Date.now()/new Date() in render): a 1-minute tick keeps
  // the period label and the next-arrow clamp correct across midnight.
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [unit, setUnit] = useState<'kwh' | 'kr'>('kwh');

  const { config } = useEnergyConfig();

  // Mobile swipe-to-close on the page root (mirrors RoomDetail's usage). The hook's own
  // interactive-target allowlist already ignores buttons/[role="button"] and anything marked
  // data-interactive="true" (the Usage chart and clock, and the period label's long-press target);
  // it's a no-op on non-mobile viewports.
  const swipe = useSwipeToClose(onClose);
  // Sheets are portaled to document.body, but React still bubbles their touch events through this
  // page; only touches on the page's own DOM may swipe it closed.
  const onPage = (handler: ((e: TouchEvent) => void) | undefined) =>
    handler && ((e: TouchEvent) => e.currentTarget.contains(e.target as Node) && handler(e));

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Dashboard tells mounted overlays when it adopts an external link, including one inside Energy.
  useEffect(() => {
    const followEnergyLink = () => {
      const hash = currentEnergyHash();
      if (hash !== '#energy' && !hash.startsWith('#energy=')) return;
      const target = energyTabFromHash(hash);
      setTab(target);
      if (target === 'bill') setCostsSource(costsSourceFromHash(hash));
    };
    window.addEventListener(ROUTE_ADOPTED_EVENT, followEnergyLink);
    return () => window.removeEventListener(ROUTE_ADOPTED_EVENT, followEnergyLink);
  }, []);

  const todayStartMs = useMemo(() => startOfLocalDay(nowMs), [nowMs]);

  const replaceEnergyHash = (nextTab: EnergyTab, nextSource: CostsSource) => {
    const targetWindow = getAccessibleHistoryWindow();
    if (!targetWindow) return;
    try {
      const hash = energyHash(nextTab, nextSource);
      replaceHistoryState(targetWindow, {}, buildHistoryUrlWithHash(targetWindow, hash));
      // The parent also polls the iframe URL. Acknowledge our own tab change before it can
      // mistake it for an incoming link and close the sheet we just opened.
      onTabHashWritten?.(hash);
    } catch (err) {
      console.debug('Failed to replace energy tab history:', err);
    }
  };

  const handleTabChange = (nextTab: EnergyTab) => {
    setTab(nextTab);
    replaceEnergyHash(nextTab, costsSource);
  };

  const handleCostsSourceChange = (source: CostsSource) => {
    setCostsSource(source);
    replaceEnergyHash('bill', source);
  };

  const handleCostsPeriodChange = (next: Period) => {
    if (next === costsPeriod) return;
    setCostsPeriod(next);
    setCostsAnchor(null);
  };

  const handlePeriodChange = (nextPeriod: Period) => {
    setPeriod(nextPeriod);
    setAnchorStartMs(startOfPeriod(nextPeriod, Date.now()));
  };

  const handleStep = (delta: 1 | -1) => {
    setAnchorStartMs(current => (delta === 1 && nextDisabled(period, current, nowMs) ? current : stepAnchor(period, current, delta)));
  };

  const nextStepDisabled = nextDisabled(period, anchorStartMs, nowMs);

  return (
    <div
      className='energy-page'
      onTouchStart={onPage(swipe.handleTouchStart)}
      onTouchMove={onPage(swipe.handleTouchMove)}
      onTouchEnd={onPage(swipe.handleTouchEnd)}
    >
      <div className='energy-page-tabs'>
        <EnergyTabs tab={tab} onChange={handleTabChange} />
      </div>

      <div className='energy-page-content'>
        <div className='energy-page-inner'>
          {tab === 'live' && config && (
            <LiveTab
              config={config}
              todayStartMs={todayStartMs}
              onOpenTab={handleTabChange}
              onOpenAppliancePlan={appliance => {
                setRequestedAppliance(appliance);
                handleTabChange('plan');
              }}
            />
          )}

          {tab === 'plan' && (
            <PlanTab requestedAppliance={requestedAppliance} onConsumeApplianceRequest={() => setRequestedAppliance(null)} />
          )}

          {tab === 'usage' && (
            <UsageTab
              period={period}
              anchorStartMs={anchorStartMs}
              todayStartMs={todayStartMs}
              nowMs={nowMs}
              nextStepDisabled={nextStepDisabled}
              onPeriodChange={handlePeriodChange}
              onStep={handleStep}
              unit={unit}
              onUnitChange={setUnit}
            />
          )}

          {tab === 'rooms' && (
            <RoomsTab
              period={period}
              anchorStartMs={anchorStartMs}
              todayStartMs={todayStartMs}
              nextStepDisabled={nextStepDisabled}
              onPeriodChange={handlePeriodChange}
              onStep={handleStep}
            />
          )}

          {tab === 'bill' && (
            <LazyBoundary
              fallback={<div className='energy-chart-skeleton' aria-hidden='true' />}
              error={<StatsState error='Could not load energy costs' onRetry={() => window.location.reload()} />}
            >
              <CostsTab
                nowMs={nowMs}
                period={costsPeriod}
                anchor={costsAnchor}
                source={costsSource}
                onPeriodChange={handleCostsPeriodChange}
                onAnchorChange={setCostsAnchor}
                onSourceChange={handleCostsSourceChange}
              />
            </LazyBoundary>
          )}
        </div>
      </div>

      <button className='energy-page-exit' onClick={onClose} aria-label='Close energy'>
        <Icon icon='mdi:chevron-left' />
      </button>
    </div>
  );
}

/** Memoised: its only prop is a stable callback, so a Dashboard re-render does not re-render the whole page. */
export const EnergyPage = memo(EnergyPageView);

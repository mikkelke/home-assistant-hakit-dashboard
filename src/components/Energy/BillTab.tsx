import { useId, useMemo, useState } from 'react';
import { Icon } from '@iconify/react';
import { BILL_HISTORY_MAX_MONTHS } from '../../config/energy';
import { HOME_TIME_ZONE } from '../../config/plan';
import {
  assembleBill,
  assembleBillPriceStats,
  fixedFeesForRange,
  useEnergyView,
  type BillBreakdown,
  type Period,
  type UseEnergyViewResult,
} from '../../energy';
import { billHistory, billHistoryStartMs, kronerBreakdown, ringFraction, type BillMonth } from '../../energy/billView';
import { homeDaysInMonth, homeMonthStartMs, homeWallTime } from '../../energy/homeTime';
import { HOME_CALENDAR } from '../../energy/period';
import { krValue, weekdayShort } from '../../energy/planView';
import { useMonthHourPrices } from '../../energy/useMonthHourPrices';
import { StatsState } from './StatsState';

interface BillTabProps {
  nowMs: number;
  period: Period;
  anchor: number;
  result: UseEnergyViewResult;
  bill: BillBreakdown | null;
}

const R = 60;
const CIRCUMFERENCE = 2 * Math.PI * R;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (ms: number, style: 'long' | 'short') =>
  style === 'short'
    ? MONTHS[homeWallTime(ms).month - 1]
    : new Date(ms).toLocaleDateString('en-GB', { month: 'long', timeZone: HOME_TIME_ZONE });
const kr0 = (value: number) => Math.round(value).toLocaleString('da-DK');
const pad = (n: number) => String(n).padStart(2, '0');

/** Copenhagen time throughout, like HA's own statistics buckets. */
function whenLabel(bucket: 'hour' | 'day' | 'month', ms: number): string {
  if (bucket === 'month') return monthName(ms, 'short');
  const t = homeWallTime(ms);
  if (bucket === 'hour') return `${pad(t.day)}.${pad(t.month)} ${pad(t.hour)}:00`;
  return `${weekdayShort(ms)} ${pad(t.day)}.${pad(t.month)}`;
}

/** Electricity cost details. The Costs tab owns the shared period and the current request. */
export function BillTab({ nowMs, period, anchor, result: { data, error, reload }, bill }: BillTabProps) {
  const { data: previous } = useEnergyView(period, HOME_CALENDAR.step(period, anchor, -1), HOME_CALENDAR);

  const firstMonth = Math.max(billHistoryStartMs(), homeMonthStartMs(nowMs, -(BILL_HISTORY_MAX_MONTHS - 1)));
  const { data: firstYear } = useEnergyView('year', HOME_CALENDAR.startOf('year', firstMonth), HOME_CALENDAR);
  const { data: thisYear } = useEnergyView('year', HOME_CALENDAR.startOf('year', nowMs), HOME_CALENDAR);

  const previousBill = useMemo(() => (previous ? assembleBill(previous, nowMs) : null), [previous, nowMs]);
  const stats = useMemo(() => (data ? assembleBillPriceStats(data) : null), [data]);
  const hours = useMonthHourPrices(period === 'month' ? anchor : null, nowMs);
  const spread = stats && (hours ? { bucket: 'hour' as const, ...hours } : stats);
  const history = useMemo(() => {
    const bars = [...(firstYear?.bars ?? []), ...(thisYear && thisYear !== firstYear ? thisYear.bars : [])];
    return bars.length > 0 ? billHistory(bars, nowMs) : [];
  }, [firstYear, thisYear, nowMs]);

  const anchorYear = homeWallTime(anchor).year;
  const feePeriod = period === 'month' || period === 'year';
  const name = period === 'month' ? monthName(anchor, 'long') : period === 'year' ? String(anchorYear) : '';
  const previousName = period === 'month' ? monthName(homeMonthStartMs(anchor, -1), 'short') : String(anchorYear - 1);
  const projected = feePeriod ? (bill?.projectedTotalKr ?? null) : null;
  const headline = projected ?? bill?.totalKr;
  const isOpenPeriod = data != null && data.startMs <= nowMs && nowMs < data.endMs;
  const change =
    feePeriod && headline != null && previousBill && previousBill.totalKr > 0 && previous?.bars[0]?.startMs === previous?.startMs
      ? Math.round(((headline - previousBill.totalKr) / previousBill.totalKr) * 100)
      : null;
  const progress = (() => {
    if (!feePeriod || !isOpenPeriod) return null;
    const t = homeWallTime(nowMs);
    return period === 'month' ? `day ${t.day} of ${homeDaysInMonth(nowMs)}` : `month ${t.month} of 12`;
  })();
  const breakdown = bill ? kronerBreakdown(bill) : null;

  return (
    <>
      {!data && (
        <div className='plan-card plan-card--chart'>
          <StatsState error={error} onRetry={reload} />
        </div>
      )}
      {data && !bill && <p className='plan-note'>No electricity cost records for this period.</p>}

      {bill && data && (
        <div className='plan-card ev-billhead'>
          <svg
            viewBox='0 0 144 144'
            width={144}
            height={144}
            className='ev-ring'
            role='img'
            aria-label={`${kr0(bill.totalKr)} kr including fixed fees`}
          >
            <circle cx={72} cy={72} r={R} className='ev-ring-track' />
            <circle
              cx={72}
              cy={72}
              r={R}
              className='ev-ring-fill'
              strokeDasharray={`${ringFraction({ ...bill, projectedTotalKr: projected }) * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
              transform='rotate(-90 72 72)'
            />
            <text x={72} y={68} textAnchor='middle' className='ev-ring-num'>
              {kr0(bill.totalKr)}
              <tspan className='ev-ring-unit'> kr</tspan>
            </text>
            <text x={72} y={86} textAnchor='middle' className='plan-label'>
              {isOpenPeriod ? 'so far + fees' : 'incl. fees'}
            </text>
            {progress && (
              <text x={72} y={102} textAnchor='middle' className='plan-label'>
                {progress}
              </text>
            )}
          </svg>
          <div className='ev-billside'>
            <div className='ev-bs'>
              <small>
                {projected != null ? 'Projected' : 'Recorded cost'}
                {name && ` · ${name}`}
              </small>
              <b>
                {projected != null ? '≈ ' : ''}
                {kr0(headline ?? 0)} kr
              </b>
            </div>
            <span className='plan-chips'>
              <span className='plan-chip plan-chip--sky'>
                <Icon icon='mdi:flash-outline' aria-hidden='true' />
                {krValue(data.totals.kWh, 1)} kWh
              </span>
              <span className='plan-chip plan-chip--ghost'>
                {feePeriod
                  ? `fees ${krValue(fixedFeesForRange(homeMonthStartMs(anchor), homeMonthStartMs(anchor, 1)))} kr/mo`
                  : `allocated fees ${krValue(bill.feesKr)} kr`}
              </span>
              {change != null && (
                <span className='plan-chip plan-chip--ghost'>
                  <Icon icon={change <= 0 ? 'mdi:trending-down' : 'mdi:trending-up'} aria-hidden='true' />
                  {change > 0 ? '+' : ''}
                  {change} % vs {previousName}
                </span>
              )}
            </span>
          </div>
        </div>
      )}

      {breakdown && (
        <>
          <div className='plan-row-head'>
            <span>Where the kroner go</span>
            <span className='plan-chip plan-chip--ghost'>{krValue(breakdown.totalKr)} kr</span>
          </div>
          <div className='plan-card'>
            <span className='ev-sharebar ev-sharebar--bill'>
              {breakdown.segments.map(segment => (
                <i key={segment.key} className={`ev-seg--${segment.key}`} style={{ flexGrow: Math.max(0, segment.kr) }} />
              ))}
            </span>
            <span className='plan-chips'>
              {breakdown.segments.map(segment => (
                <span key={segment.key} className='plan-chip plan-chip--ghost'>
                  <i className={`plan-dot ev-seg--${segment.key}`} />
                  {segment.label} {krValue(segment.kr)}
                </span>
              ))}
            </span>
          </div>
        </>
      )}

      {bill && stats && spread && (
        <div className='ev-grid3'>
          <div className='ev-stat'>
            <small>Cheapest {spread.bucket}</small>
            <b className='band--cheap'>{krValue(spread.min.price)}</b>
            <span>{whenLabel(spread.bucket, spread.min.startMs)}</span>
          </div>
          <div className='ev-stat'>
            <small>You paid</small>
            <b>{krValue(stats.avgPaidKrPerKwh)}</b>
            <span>kr/kWh avg</span>
          </div>
          <div className='ev-stat'>
            <small>Priciest {spread.bucket}</small>
            <b className='band--expensive'>{krValue(spread.max.price)}</b>
            <span>{whenLabel(spread.bucket, spread.max.startMs)}</span>
          </div>
        </div>
      )}

      {feePeriod && history.length > 1 && <BillHistory months={history} />}
    </>
  );
}

const HW = 352;
const HH = 100;
const HTOP = 20;
const HBASE = 78;

function BillHistory({ months }: { months: BillMonth[] }) {
  const hatch = useId();
  const [selectedStart, setSelectedStart] = useState<number | null>(null);
  const known = months.filter((m): m is BillMonth & { kr: number } => m.kr != null);
  if (known.length === 0) return null;
  const selected = known.find(month => month.startMs === selectedStart);
  const max = Math.max(...known.map(m => m.kr));
  const min = Math.min(...known.map(m => m.kr));
  const slot = HW / months.length;
  const barW = Math.min(20, slot * 0.62);
  const first = months[0].startMs;
  const labelled = new Set([
    known.find(m => m.kr === max)?.startMs,
    known.find(m => m.kr === min)?.startMs,
    months[months.length - 1].startMs,
  ]);

  return (
    <>
      <div className='plan-row-head'>
        <span>
          Since {monthName(first, 'short')} {homeWallTime(first).year}
        </span>
        <span className='plan-chip plan-chip--ghost'>kr / month</span>
        {months[months.length - 1].projected && <span className='plan-chip plan-chip--sky'>projected</span>}
      </div>
      <div className='plan-card plan-card--chart'>
        <svg viewBox={`0 0 ${HW} ${HH}`} className='plan-chart' role='group' aria-label='Electricity cost by month' data-interactive='true'>
          <defs>
            <pattern id={hatch} width={5} height={5} patternUnits='userSpaceOnUse' patternTransform='rotate(45)'>
              <rect width={2.2} height={5} fill='#38bdf8' />
            </pattern>
          </defs>
          {months.map((month, i) => {
            const cx = (i + 0.5) * slot;
            const h = month.kr != null && max > 0 ? Math.max(2, (month.kr / max) * (HBASE - HTOP)) : 0;
            return (
              <g key={month.startMs}>
                {month.kr != null && (
                  <g
                    className='costs-history-month'
                    role='button'
                    tabIndex={0}
                    aria-pressed={selectedStart === month.startMs}
                    aria-label={`${monthName(month.startMs, 'long')} ${homeWallTime(month.startMs).year}`}
                    onClick={() => setSelectedStart(month.startMs)}
                    onKeyDown={event => {
                      if (event.key !== 'Enter' && event.key !== ' ') return;
                      event.preventDefault();
                      setSelectedStart(month.startMs);
                    }}
                  >
                    <rect
                      x={cx - barW / 2}
                      y={HBASE - h}
                      width={barW}
                      height={h}
                      rx={3}
                      fill={month.projected ? `url(#${hatch})` : undefined}
                      className={month.projected ? 'ev-hist-proj' : 'ev-hist'}
                    />
                    <rect x={i * slot} y={HTOP} width={slot} height={HBASE - HTOP + 3} rx={3} className='costs-history-hit' />
                  </g>
                )}
                {month.kr != null && labelled.has(month.startMs) && (
                  <text x={cx} y={HBASE - h - 5} textAnchor='middle' className='plan-label plan-label--bold plan-label--strong'>
                    {kr0(month.kr)}
                  </text>
                )}
                <text x={cx} y={95} textAnchor='middle' className={`plan-label ${i === months.length - 1 ? 'ev-label-on' : ''}`}>
                  {monthName(month.startMs, 'short')}
                </text>
              </g>
            );
          })}
        </svg>
        <div className='plan-chips costs-history-detail' aria-live='polite'>
          {selected ? (
            <span className='plan-chip plan-chip--sky'>
              {monthName(selected.startMs, 'long')} {homeWallTime(selected.startMs).year} · {selected.projected ? '≈ ' : ''}
              {krValue(selected.kr)} kr{selected.projected ? ' projected' : ''}
            </span>
          ) : (
            <span className='plan-chip plan-chip--ghost'>Select a month for its cost</span>
          )}
        </div>
      </div>
    </>
  );
}

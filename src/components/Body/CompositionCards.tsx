import { useMemo, useState, type ReactNode } from 'react';
import { Icon } from '@iconify/react';
import { formatDecimal } from '../../utils/format';
import { BODY_RANGES, DAY_MS, rangeDomain, trend, type BodyRange, type Weighing } from '../../body/weighings';
import {
  fatFreeGoal,
  fatGoal,
  lossSplit,
  muscleNow,
  scanOffset,
  thirtyDayChange,
  weightGoal,
  type BodyProfile,
  type BodySnapshot,
  type CompositionPoint,
  type GoalStatus,
  type LossSplit,
  type Means,
} from '../../body/composition';
import { useChartSize } from '../../body/useChartSize';
import { dateLabel, monthName, monthYearLabel, selectedLeftPct, signed, whenLabel } from '../../body/chartScale';
import type { BodyInsights } from '../../body/insights';
import { BodyChart } from './BodyChart';
import { Segment } from './Segment';
import { SwingGauge } from './SwingGauge';

const kg = (value: number) => formatDecimal(value, 1);
const pct = (value: number) => formatDecimal(value, 1);
const monthOf = (ts: number) => monthName(new Date(ts).getMonth() + 1);

function CompositionBar({ fatPct }: { fatPct: number }) {
  return (
    <div className='body-comp-bar' aria-hidden='true'>
      <span className='is-fat' style={{ flexBasis: `${fatPct}%` }} />
      <span className='is-free' style={{ flexBasis: `${100 - fatPct}%` }} />
    </div>
  );
}

interface HeroProps {
  snapshot: BodySnapshot;
  insights: BodyInsights;
  nowMs: number;
}

/** The latest weighing: kg, how it moved, and what it is made of. */
export function CompositionHero({ snapshot, insights, nowMs }: HeroProps) {
  const { latest, peak, current } = snapshot;
  const change30 = thirtyDayChange(snapshot, 'kg');
  const { offset, swing, since, firstYear } = insights;
  return (
    <section className='body-card body-now' aria-label='Now'>
      <div className='body-hero-top'>
        <span className='body-caption'>Now</span>
        <span className='body-chip is-quiet'>
          <Icon icon='mdi:scale-bathroom' aria-hidden='true' />
          {whenLabel(latest.ts, nowMs)}
        </span>
      </div>
      <div className='body-hero-main'>
        <div className='body-hero-weight'>
          <div className='body-figure'>
            {kg(latest.kg)}
            <span className='body-figure-unit'>kg</span>
          </div>
          <div className='body-chips'>
            {change30 != null && (
              <span className='body-chip'>
                <Icon icon={change30 <= 0 ? 'mdi:trending-down' : 'mdi:trending-up'} aria-hidden='true' />
                {signed(change30)}
                <span className='body-chip-label'>30 d</span>
              </span>
            )}
            {peak && (
              <span className='body-chip'>
                <Icon icon='mdi:flag-outline' aria-hidden='true' />
                {signed(current.kg - peak.means.kg)}
                <span className='body-chip-label'>since {monthOf(peak.ts)}</span>
              </span>
            )}
            {since && (
              <span className='body-chip'>
                <Icon icon={since.direction === 'down' ? 'mdi:arrow-collapse-down' : 'mdi:arrow-collapse-up'} aria-hidden='true' />
                <span className='body-chip-label'>
                  {since.direction === 'down' ? 'Lowest' : 'Highest'} since {since.ts == null ? firstYear : monthYearLabel(since.ts)}
                </span>
              </span>
            )}
          </div>
        </div>
        <div className='body-comp'>
          <CompositionBar fatPct={latest.fatPct} />
          <div className='body-comp-legend'>
            <span>
              <span className='body-swatch is-fat' aria-hidden='true' />
              <b>{kg(latest.fatKg)} kg</b>
              <em>Fat {pct(latest.fatPct)} %</em>
            </span>
            <span>
              <span className='body-swatch is-weight' aria-hidden='true' />
              <b>{kg(latest.fatFreeKg)} kg</b>
              <em>Fat-free {pct(100 - latest.fatPct)} %</em>
            </span>
          </div>
          {offset != null && swing != null && <SwingGauge offset={offset} swing={swing} />}
        </div>
      </div>
    </section>
  );
}

const STATUS_ICON: Record<GoalStatus, string> = {
  met: 'mdi:check',
  open: 'mdi:target',
  warn: 'mdi:alert-outline',
};

function GoalRow({
  status,
  icon,
  title,
  detail,
  value,
  unit,
  progress,
}: {
  status: GoalStatus;
  icon?: string;
  title: string;
  detail: ReactNode;
  value: string;
  unit: string;
  progress?: number | null;
}) {
  return (
    <li className='body-goal'>
      <span
        className={`body-goal-icon is-${status}`}
        role='img'
        aria-label={status === 'met' ? 'Met' : status === 'warn' ? 'Watch' : 'In progress'}
      >
        <Icon icon={icon ?? STATUS_ICON[status]} aria-hidden='true' />
      </span>
      <span className='body-goal-text'>
        <b>{title}</b>
        <span>{detail}</span>
        {progress != null && (
          <span className='body-goal-bar' aria-hidden='true'>
            <i style={{ width: `${(progress * 100).toFixed(1)}%` }} />
          </span>
        )}
      </span>
      <span className='body-goal-value'>
        {value}
        <small>{unit}</small>
      </span>
    </li>
  );
}

interface GoalsProps {
  points: CompositionPoint[];
  snapshot: BodySnapshot;
  profile: BodyProfile | null;
  nowMs: number;
}

export function GoalsCard({ points, snapshot, profile, nowMs }: GoalsProps) {
  const goals = profile?.goals;
  const fat = goals?.fatPctBelow != null ? fatGoal(points, snapshot, goals.fatPctBelow, nowMs) : null;
  const free = fatFreeGoal(snapshot);
  const weight = goals?.weightKgBelow != null ? weightGoal(points, snapshot, goals.weightKgBelow) : null;
  if (!fat && !free && !weight) return null;
  return (
    <section className='body-card body-goals' aria-label='Goals'>
      <div className='body-hero-top'>
        <span className='body-caption'>Goals</span>
      </div>
      <ul className='body-goal-list'>
        {fat && (
          <GoalRow
            status={fat.status}
            title={`Fat below ${pct(fat.goalPct)} %`}
            detail={
              fat.status === 'met'
                ? 'Reached'
                : `${pct(fat.pointsToGo)} pt · ${kg(fat.fatKgToGo)} kg fat to go${fat.etaTs != null ? ` · ${monthYearLabel(fat.etaTs)}` : ''}`
            }
            value={pct(fat.currentPct)}
            unit={fat.fromPct != null ? `% from ${pct(fat.fromPct)}` : '%'}
            progress={fat.progress}
          />
        )}
        {free && (
          <GoalRow
            status={free.status}
            icon={free.status === 'met' ? undefined : 'mdi:arm-flex'}
            title='Keep muscle'
            detail={`Fat-free ${signed(free.change30)} kg in 30 d`}
            value={kg(free.currentKg)}
            unit='kg fat-free'
          />
        )}
        {weight && (
          <GoalRow
            status={weight.status}
            title={`Weight below ${kg(weight.goalKg)} kg`}
            detail={
              weight.status === 'open'
                ? `${kg(weight.kgToGo)} kg to go`
                : weight.reachedTs != null
                  ? `Since ${dateLabel(weight.reachedTs, nowMs)}`
                  : 'Reached'
            }
            value={kg(weight.currentKg)}
            unit='kg'
          />
        )}
      </ul>
    </section>
  );
}

function lossMessage(split: LossSplit): { ok: boolean; text: string } {
  if (split.level == null) return { ok: true, text: 'No loss in this period.' };
  if (split.level === 'fat') return { ok: true, text: 'Most of the loss is fat.' };
  if (split.level === 'fluid')
    return { ok: false, text: "Less than half was fat. The scale's split moves with fluid, so it only counts over several weeks." };
  const rest = 'the rest is mostly water and glycogen.';
  if (split.muscleKg == null) return { ok: false, text: `Just over half is fat; ${rest}` };
  const muscle = split.muscleKg < 0 ? `Skeletal muscle is ${kg(-split.muscleKg)} kg of it` : 'Skeletal muscle held';
  return { ok: false, text: `Just over half is fat. ${muscle}; ${rest}` };
}

type LossMode = 'peak' | '30';

export function LossCard({ snapshot }: { snapshot: BodySnapshot }) {
  const { peak, current, last30, prev30 } = snapshot;
  const modes: { key: LossMode; label: string; from: Means | null; to: Means | null }[] = [
    { key: 'peak', label: peak ? `Since ${monthOf(peak.ts)}` : '', from: peak?.means ?? null, to: current },
    { key: '30', label: '30 d', from: prev30, to: last30 },
  ];
  const available = modes.filter(m => m.from && m.to);
  const [picked, setPicked] = useState<LossMode>('peak');
  const mode = available.find(m => m.key === picked) ?? available[0];
  if (!mode || !mode.from || !mode.to) return null;
  const split = lossSplit(mode.from, mode.to);
  const message = lossMessage(split);
  const fatShare = Math.round(split.fatShare * 100);
  return (
    <section className='body-card body-loss' aria-label='Where the loss went'>
      <div className='body-history-head'>
        <span className='body-caption'>Where it went</span>
        {available.length > 1 && <Segment options={available} value={mode.key} onChange={setPicked} label='Period' />}
      </div>
      <div className='body-loss-total'>
        {signed(split.kg)}
        <span className='body-figure-unit'>kg</span>
        <span className='body-loss-span'>
          {mode.key === 'peak' && peak ? `since ${monthYearLabel(peak.ts)}` : 'last 30 d vs the 30 before'}
        </span>
      </div>
      {split.level != null && (
        <div className='body-split' role='img' aria-label={`${fatShare} % fat, ${100 - fatShare} % fat-free`}>
          <span className='is-fat' style={{ flexBasis: `${fatShare}%` }}>
            {fatShare >= 12 && `${fatShare} %`}
          </span>
          <span className='is-free' style={{ flexBasis: `${100 - fatShare}%` }}>
            {100 - fatShare >= 12 && `${100 - fatShare} %`}
          </span>
        </div>
      )}
      <div className='body-split-legend'>
        <span>
          <span className='body-swatch is-fat' aria-hidden='true' />
          Fat <b>{signed(split.fatKg)} kg</b>
        </span>
        <span>
          <span className='body-swatch is-weight' aria-hidden='true' />
          Fat-free <b>{signed(split.fatFreeKg)} kg</b>
        </span>
      </div>
      {split.muscleKg != null && (
        <div className='body-split-muscle'>
          <span className='body-swatch is-muscle' aria-hidden='true' />
          <span>of which skeletal muscle</span>
          <b>{signed(split.muscleKg)} kg</b>
        </div>
      )}
      <p className={`body-message ${message.ok ? 'is-ok' : 'is-note'}`}>
        <Icon icon={message.ok ? 'mdi:check-circle-outline' : 'mdi:information-outline'} aria-hidden='true' />
        <span>{message.text}</span>
      </p>
    </section>
  );
}

type SeriesKey = 'fatKg' | 'fatFreeKg' | 'muscleKg';

const SERIES: { key: SeriesKey; label: string; tone: string; swatch: string }[] = [
  { key: 'fatKg', label: 'Fat', tone: 'var(--body-fat)', swatch: 'is-fat' },
  { key: 'fatFreeKg', label: 'Fat-free', tone: 'var(--body-weight)', swatch: 'is-weight' },
  { key: 'muscleKg', label: 'Skeletal muscle', tone: 'var(--body-muscle)', swatch: 'is-muscle' },
];

const TAU_DAYS: Record<BodyRange, number> = { '3m': 7, '1y': 14, all: 45 };

function Multiple({
  series,
  points,
  domain,
  range,
  selected,
  onSelect,
  axis,
}: {
  series: (typeof SERIES)[number];
  points: CompositionPoint[];
  domain: [number, number];
  range: BodyRange;
  selected: number | null;
  onSelect: (ts: number | null) => void;
  axis: boolean;
}) {
  const [plotRef, { width, height }] = useChartSize<HTMLDivElement>({ width: 340, height: axis ? 112 : 90 });
  const values = useMemo(
    () => points.flatMap(p => (p[series.key] == null ? [] : [{ ts: p.ts, value: p[series.key] as number }])),
    [points, series.key]
  );
  const line = useMemo(() => trend(values, TAU_DAYS[range] * DAY_MS), [values, range]);
  const inRange = values.filter(v => v.ts >= domain[0] && v.ts <= domain[1]).length;
  return (
    <div className='body-multiple'>
      <span className='body-multiple-name'>
        <span className={`body-swatch ${series.swatch}`} aria-hidden='true' />
        {series.label}
        <span className='body-chip-label'>kg</span>
      </span>
      <div className={`body-multiple-plot${axis ? ' has-axis' : ''}`} ref={plotRef}>
        <BodyChart
          points={values}
          trend={line}
          domain={domain}
          width={width}
          height={height}
          dense={inRange > 100}
          selected={selected}
          onSelect={onSelect}
          label={`${series.label} in kg`}
          tone={series.tone}
          axis={axis}
        />
      </div>
    </div>
  );
}

export function CompositionTrendCard({ points, nowMs }: { points: CompositionPoint[]; nowMs: number }) {
  const [range, setRange] = useState<BodyRange>('1y');
  const [selected, setSelected] = useState<number | null>(null);
  const [readoutRef, { width }] = useChartSize<HTMLDivElement>({ width: 340, height: 44 });
  const asWeighings = useMemo<Weighing[]>(() => points.map(p => ({ ts: p.ts, kg: p.kg, fatPct: p.fatPct })), [points]);
  const domain = rangeDomain(range, asWeighings, nowMs);
  const shown = SERIES.filter(s => s.key !== 'muscleKg' || points.some(p => p.muscleKg != null && p.ts >= domain[0]));
  const sel = (selected == null ? null : points.find(p => p.ts === selected)) ?? null;
  const at = sel ?? points[points.length - 1];

  const pickRange = (next: BodyRange) => {
    setRange(next);
    setSelected(null);
  };

  return (
    <section className='body-card body-trend' aria-label='Composition trend'>
      <div className='body-history-head'>
        <span className='body-caption'>Composition</span>
        <Segment options={BODY_RANGES} value={range} onChange={pickRange} label='Range' />
      </div>
      <div className='body-readout' ref={readoutRef} aria-live='polite'>
        {at && (
          <div
            className={sel ? 'body-readout-pick' : 'body-readout-latest'}
            style={sel ? { left: `${Math.min(76, Math.max(24, selectedLeftPct(sel.ts, domain, width)))}%` } : undefined}
          >
            <span className='body-readout-date'>{sel ? whenLabel(sel.ts, nowMs) : 'Latest'}</span>
            <span className='body-readout-values'>
              <span>
                <span className='body-swatch is-fat' aria-hidden='true' />
                {kg(at.fatKg)}
              </span>
              <span>
                <span className='body-swatch is-weight' aria-hidden='true' />
                {kg(at.fatFreeKg)}
              </span>
              {at.muscleKg != null && (
                <span>
                  <span className='body-swatch is-muscle' aria-hidden='true' />
                  {kg(at.muscleKg)}
                </span>
              )}
              <span className='body-chip-unit'>kg</span>
            </span>
          </div>
        )}
      </div>
      {shown.map((s, i) => (
        <Multiple
          key={s.key}
          series={s}
          points={points}
          domain={domain}
          range={range}
          selected={selected}
          onSelect={setSelected}
          axis={i === shown.length - 1}
        />
      ))}
    </section>
  );
}

function Ring({ share, value }: { share: number; value: number }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <svg className='body-ring' viewBox='0 0 108 108' role='img' aria-label={`${kg(value)} kg skeletal muscle`}>
      <circle className='body-ring-track' cx='54' cy='54' r={r} />
      <circle
        className='body-ring-value'
        cx='54'
        cy='54'
        r={r}
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.min(1, Math.max(0, share)))}
        transform='rotate(-90 54 54)'
      />
      <text className='body-ring-figure' x='54' y='58' textAnchor='middle'>
        {kg(value)}
      </text>
      <text className='body-ring-unit' x='54' y='74' textAnchor='middle'>
        kg
      </text>
    </svg>
  );
}

function Sparkline({ points, nowMs }: { points: { ts: number; value: number }[]; nowMs: number }) {
  const [ref, { width, height }] = useChartSize<HTMLDivElement>({ width: 340, height: 64 });
  const line = useMemo(() => trend(points, 7 * DAY_MS), [points]);
  if (points.length < 2) return null;
  const from = points[0].ts;
  const lo = Math.min(...points.map(p => p.value)) - 0.4;
  const hi = Math.max(...points.map(p => p.value)) + 0.4;
  const padX = 4;
  const bottom = 16;
  const x = (ts: number) => padX + ((ts - from) / Math.max(1, nowMs - from)) * (width - 2 * padX);
  const y = (v: number) => 4 + ((hi - v) / Math.max(1e-6, hi - lo)) * (height - 4 - bottom);
  const path = line.map((p, i) => `${i ? 'L' : 'M'}${x(p.ts).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  return (
    <div className='body-spark' ref={ref}>
      <svg viewBox={`0 0 ${width} ${height}`} aria-hidden='true'>
        {points.map(p => (
          <circle key={p.ts} className='body-spark-dot' cx={x(p.ts)} cy={y(p.value)} r={2.4} />
        ))}
        <path className='body-spark-line' d={path} />
        <text className='body-chart-xlabel' x={padX} y={height - 3}>
          {dateLabel(from, nowMs)}
        </text>
        <text className='body-chart-xlabel' x={width - padX} y={height - 3} textAnchor='end'>
          Today
        </text>
      </svg>
    </div>
  );
}

export function MuscleCard({ points, snapshot, nowMs }: { points: CompositionPoint[]; snapshot: BodySnapshot; nowMs: number }) {
  const now = muscleNow(points, nowMs);
  const { peak, current, latest } = snapshot;
  const sinceTs = peak ? new Date(new Date(peak.ts).getFullYear(), 0, 1).getTime() : nowMs - 365 * DAY_MS;
  const spark = useMemo(
    () => points.flatMap(p => (p.muscleKg != null && p.ts >= sinceTs ? [{ ts: p.ts, value: p.muscleKg }] : [])),
    [points, sinceTs]
  );
  if (now == null) return null;
  const firstLive = points.find(p => p.live);
  const change = peak && peak.means.muscleKg != null && current.muscleKg != null ? current.muscleKg - peak.means.muscleKg : null;
  const share = now / latest.kg;
  return (
    <section className='body-card body-muscle' aria-label='Skeletal muscle'>
      <div className='body-hero-top'>
        <span className='body-caption'>Skeletal muscle</span>
        <span className='body-chip is-quiet'>
          <Icon icon='mdi:sine-wave' aria-hidden='true' />
          Impedance
        </span>
      </div>
      <div className='body-muscle-row'>
        <Ring share={share} value={now} />
        <div className='body-muscle-facts'>
          <span className='body-chip'>
            <Icon icon='mdi:arm-flex' aria-hidden='true' />
            {Math.round(share * 100)} %<span className='body-chip-label'>of weight</span>
          </span>
          {change != null && peak && (
            <span className='body-chip'>
              <Icon icon='mdi:flag-outline' aria-hidden='true' />
              {signed(change)} kg<span className='body-chip-label'>since {monthOf(peak.ts)}</span>
            </span>
          )}
          {firstLive && <span className='body-muscle-source'>Huawei history, impedance since {dateLabel(firstLive.ts, nowMs)}</span>}
        </div>
      </div>
      <Sparkline points={spark} nowMs={nowMs} />
    </section>
  );
}

export function ScanCard({
  points,
  snapshot,
  profile,
  nowMs,
}: {
  points: CompositionPoint[];
  snapshot: BodySnapshot;
  profile: BodyProfile | null;
  nowMs: number;
}) {
  const scan = profile?.scan;
  const result = scan ? scanOffset(points, scan, snapshot.current.fatPct) : null;
  if (!result) return null;
  const goal = profile?.goals?.fatPctBelow ?? null;
  const today = snapshot.current.fatPct;
  const marks = [
    ...(goal != null ? [{ key: 'goal', label: 'Goal', value: goal }] : []),
    { key: 'scale', label: 'Scale', value: today },
    { key: 'scan', label: 'Scan', value: result.onScanPct },
  ];
  const lo = Math.floor(Math.min(...marks.map(m => m.value)) - 2);
  const hi = Math.ceil(Math.max(...marks.map(m => m.value)) + 2);
  const at = (v: number) => `${(((v - lo) / (hi - lo)) * 100).toFixed(1)}%`;
  return (
    <section className='body-card body-scan' aria-label='Scan vs scale'>
      <div className='body-hero-top'>
        <span className='body-caption'>Scan vs scale</span>
        <span className='body-chip is-quiet'>
          <Icon icon='mdi:radiology-box-outline' aria-hidden='true' />
          {dateLabel(result.scan.ts, nowMs)}
        </span>
      </div>
      <div className='body-scan-tiles'>
        <div>
          <em>Scan</em>
          <b>{pct(result.scan.fatPct)} %</b>
          {result.scan.fatKg != null && <span>{kg(result.scan.fatKg)} kg fat</span>}
        </div>
        <div>
          <em>Scale, 4 wk before</em>
          <b>{pct(result.scaleThenPct)} %</b>
          <span>{signed(-result.offsetPct)} pt</span>
        </div>
      </div>
      <p className='body-scan-text'>
        Today's <b>{pct(today)} %</b> on the scale is about <b>{pct(result.onScanPct)} %</b> on a scan.
      </p>
      <div className='body-marks' role='img' aria-label={marks.map(m => `${m.label} ${pct(m.value)} %`).join(', ')}>
        <div className='body-marks-track' />
        {marks.map(m => (
          <div key={m.key} className={`body-mark is-${m.key}`} style={{ left: at(m.value) }}>
            <span>
              {m.label} {pct(m.value)}
            </span>
            <i />
          </div>
        ))}
      </div>
    </section>
  );
}

import { Fragment, useEffect, useState } from 'react';
import type { Presence } from './presence';
import type { Connection } from 'home-assistant-js-websocket';
import { supportsDeparture, type DepartureCheck } from './departureEstimate';
import { Icon } from '@iconify/react';
import { HOME_TIME_ZONE } from '../../config/plan';
import { formatHomeClock, homeDayStartMs } from '../../energy/homeTime';
import './PersonTimeline.css';

export interface Passage {
  source?: 'phone' | 'baseline';
  openedAt: number;
  closedAt?: number | null;
  wifiAt?: number | null;
  confirmedAt: number | null;
  direction: 'entered' | 'left' | 'unknown';
  status: 'confirmed' | 'uncertain' | 'pending';
}

interface Props {
  /** Only residents visible to this viewer. One record per opening, times in epoch milliseconds. */
  people: readonly {
    id: string;
    name: string;
    passages: readonly Passage[];
    diagnostics?: readonly number[];
    current?: Presence;
    checks?: ReadonlyMap<number, DepartureCheck>;
  }[];
  initialId: string;
  snapshot?: number;
  offline?: boolean;
  connection?: Connection;
}

const day = new Intl.DateTimeFormat('en-GB', { timeZone: HOME_TIME_ZONE, weekday: 'short', day: 'numeric', month: 'short' });
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: HOME_TIME_ZONE, timeStyle: 'medium' });
const hour = 3600000;
const labels = { home: 'Home', likely: 'Likely home', away: 'Away', uncertain: 'Not sure', pending: 'Checking…' };

function state(p: Passage, snapshot: number) {
  if (p.direction === 'unknown') return 'uncertain';
  if (p.source) return p.direction === 'entered' ? 'home' : 'away';
  if (p.status !== 'confirmed') return p.status;
  if (p.confirmedAt == null || !(p.confirmedAt >= p.openedAt && p.confirmedAt <= snapshot)) return 'uncertain';
  return p.direction === 'entered' ? 'home' : 'away';
}

function duration(ms: number) {
  const h = Math.floor(ms / hour);
  const m = Math.floor(ms / 60000) % 60;
  return h ? `${h} hr ${m} min` : m ? `${m} min` : 'Under a minute';
}

function PassageRow({ event, prior, snapshot }: { event: Passage; prior?: Passage; snapshot: number }) {
  const current = state(event, snapshot);
  const previous = prior && state(prior, snapshot);
  const known = current === 'home' || current === 'away';
  const arrival = event.direction === 'entered';
  if (event.source === 'phone')
    return (
      <div className='ph-phone'>
        <Icon icon='mdi:wifi' />
        <span>
          Wi-Fi {arrival ? 'connected' : 'disconnected'}
          <small>Door time unknown</small>
        </span>
        {formatHomeClock(event.openedAt)}
      </div>
    );
  const title = known ? (arrival ? 'Came home' : 'Went out') : arrival ? 'Possible arrival' : 'Possible departure';
  const subtitle =
    known && prior && !prior.source && previous === (arrival ? 'away' : 'home')
      ? `${labels[previous]} for ${duration(event.openedAt - prior.openedAt).toLowerCase()}`
      : known
        ? null
        : labels[current];
  const evidence: [string, number | undefined | null][] = [
    ['Door opened', event.openedAt],
    ['Door closed', event.closedAt],
    [arrival ? 'Wi-Fi connected' : 'Wi-Fi disconnected', event.wifiAt],
    ['Confirmed', known ? event.confirmedAt : null],
  ];
  return (
    <details>
      <summary data-state={current}>
        <Icon icon={known ? (arrival ? 'mdi:login' : 'mdi:logout') : 'mdi:help'} aria-hidden />
        <span className='ph-action'>
          {title}
          {subtitle && <small>{subtitle}</small>}
        </span>
        {formatHomeClock(event.openedAt)}
        <Icon icon='mdi:chevron-down' aria-hidden />
      </summary>
      <dl>
        {evidence
          .sort(([, a], [, b]) => (a ?? Infinity) - (b ?? Infinity))
          .map(
            ([label, at]) =>
              at != null &&
              at <= snapshot && (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {homeDayStartMs(at) !== homeDayStartMs(event.openedAt) && day.format(at) + ' '}
                    {clock.format(at)}
                  </dd>
                </div>
              )
          )}
      </dl>
    </details>
  );
}

export function PersonTimeline({ people, initialId, snapshot, offline, connection }: Props) {
  const [id, select] = useState(initialId);
  const person = people.find(p => p.id === id) ?? people[0];
  if (!person) return <p role='status'>No visible residents</p>;
  return (
    <div className='person-history'>
      <header>
        Last 7 days
        {snapshot != null && (
          <small>
            {day.format(snapshot)} · {formatHomeClock(snapshot)}
          </small>
        )}
      </header>
      <div role='group' aria-label='Person'>
        {people.map(p => (
          <button key={p.id} type='button' aria-pressed={p.id === person.id} onClick={() => select(p.id)}>
            {p.name}
          </button>
        ))}
      </div>
      {offline && (
        <p role='status'>{snapshot == null ? 'Can’t load the timeline. Trying again…' : 'Showing the last update. Trying again…'}</p>
      )}
      {snapshot != null ? (
        <History key={person.id} connection={connection} person={person} snapshot={snapshot} />
      ) : (
        !offline && (
          <div className='ph-layout ph-loading' role='status' aria-label='Loading timeline'>
            <section aria-hidden='true'>
              <i />
              <i />
            </section>
            <div aria-hidden='true'>
              <i />
              <i />
              <i />
            </div>
          </div>
        )
      )}
    </div>
  );
}

function DepartureNote({ check, connection, arrival }: { check: DepartureCheck; connection: Connection; arrival: number }) {
  const [likely, setLikely] = useState<boolean>();
  const { opened, closed, disconnected, area, room } = check;
  useEffect(() => {
    let active = true;
    supportsDeparture(connection, { opened, closed, disconnected, area, room }).then(
      supported => {
        if (active) setLikely(supported);
      },
      () => {
        if (active) setLikely(false);
      }
    );
    return () => {
      active = false;
    };
  }, [connection, opened, closed, disconnected, area, room]);
  if (likely == null) return <>…</>;
  if (!likely) return <>No departure recorded</>;
  return (
    <>
      Likely went out around {formatHomeClock(check.closed)}
      {homeDayStartMs(check.closed) !== homeDayStartMs(arrival) && ' · ' + day.format(check.closed)}
    </>
  );
}

function History({ person, snapshot, connection }: { person: Props['people'][number]; snapshot: number; connection?: Connection }) {
  const events = person.passages.filter(p => p.openedAt <= snapshot).sort((a, b) => a.openedAt - b.openedAt);
  const latest = events.at(-1);
  const phoneOnly = events.filter(e => e.source === 'phone').reverse();
  const current = person.current ?? (latest && !latest.source ? state(latest, snapshot) : 'uncertain');
  const today = homeDayStartMs(snapshot);
  const yesterday = homeDayStartMs(today - 1);
  const days = new Map<number, number[]>([[today, []]]);
  const gaps = new Map<number, React.ReactNode>();
  let newer: number | undefined;
  for (let i = events.length - 1; i >= 0; --i) {
    if (events[i].source || events[i].direction === 'unknown') continue;
    const mode = state(events[i], snapshot);
    if (newer != null && (mode === 'home' || mode === 'away') && state(events[newer], snapshot) === mode) {
      const arrival = events[newer].openedAt;
      const check = mode === 'home' && person.checks?.get(arrival);
      gaps.set(
        newer,
        check && connection ? (
          <DepartureNote key={`${check.closed}-${check.disconnected}`} check={check} connection={connection} arrival={arrival} />
        ) : mode === 'home' ? (
          'No departure recorded'
        ) : (
          'No arrival recorded'
        )
      );
    }
    newer = i;
    const start = homeDayStartMs(events[i].openedAt);
    if (!days.has(start)) days.set(start, []);
    days.get(start)!.push(i);
  }

  const from = snapshot - 24 * hour;
  const start = events.filter(p => p.openedAt <= from).length - 1;
  const spans = [events[start], ...events.slice(start + 1)];
  const lastTrip = events.filter(p => !p.source && ['home', 'away'].includes(state(p, snapshot))).at(-1);
  const estimate =
    person.current === 'likely' || person.current === 'uncertain' || !latest || !!latest.source || latest.direction === 'unknown';
  const reference = estimate ? lastTrip : latest;
  return (
    <div className='ph-layout'>
      <section data-state={current} aria-label={person.name}>
        <Icon
          icon={
            current === 'home' || current === 'likely' ? 'mdi:home-outline' : current === 'away' ? 'mdi:home-export-outline' : 'mdi:help'
          }
          aria-hidden
        />
        <h2>{labels[current]}</h2>
        {current === 'likely' ? (
          <p>Arrival time unknown</p>
        ) : reference ? (
          <p>
            {estimate
              ? reference.direction === 'entered'
                ? 'Last came home'
                : 'Last went out'
              : current === 'home' || current === 'away'
                ? 'Since'
                : 'Door opened'}{' '}
            {homeDayStartMs(reference.openedAt) !== today && day.format(reference.openedAt) + ' · '}
            {formatHomeClock(reference.openedAt)}
          </p>
        ) : (
          <p>No recent trips to show</p>
        )}
        <div className='ph-bar' aria-label='Last 24 hours' role='list'>
          {spans.map((p, i) => {
            const length = (spans[i + 1]?.openedAt ?? snapshot) - (i ? p.openedAt : from);
            const mode = p ? state(p, snapshot) : 'uncertain';
            return (
              length > 0 && (
                <span
                  key={i}
                  role='listitem'
                  aria-label={labels[mode] + ', ' + duration(length)}
                  data-state={mode}
                  className={p?.source ? 'ph-estimate' : undefined}
                  style={{ flex: length }}
                />
              )
            );
          })}
        </div>
        <div className='ph-scale'>
          {[0, 6, 12, 18, 24].map(h => (
            <span key={h}>{formatHomeClock(from + h * hour)}</span>
          ))}
        </div>
        <div className='ph-key'>
          {(['home', 'away', 'uncertain'] as const).map(key => (
            <span key={key} data-state={key}>
              {labels[key]}
            </span>
          ))}
        </div>
        {spans.some(p => p?.source && p.direction !== 'unknown') && <small className='ph-note'>Dotted times are estimates</small>}
      </section>
      <div>
        {Array.from(days, ([start, indexes]) => (
          <article key={start}>
            <h3>
              {start === today ? 'Today' : start === yesterday ? 'Yesterday' : day.format(start)}{' '}
              {start >= yesterday && <small>{day.format(start)}</small>}
            </h3>
            <div>
              {indexes.length ? (
                indexes.map(i => (
                  <Fragment key={events[i].openedAt}>
                    <PassageRow event={events[i]} prior={events[i - 1]} snapshot={snapshot} />
                    {gaps.has(i) && <div className='ph-gap'>{gaps.get(i)}</div>}
                  </Fragment>
                ))
              ) : (
                <p>No arrivals or departures recorded</p>
              )}
            </div>
          </article>
        ))}
        {!!phoneOnly.length && (
          <details className='ph-diagnostics'>
            <summary>Phone activity ({phoneOnly.length})</summary>
            {phoneOnly.map(event => (
              <div key={event.openedAt}>
                <small>{day.format(event.openedAt)}</small>
                <PassageRow event={event} snapshot={snapshot} />
              </div>
            ))}
          </details>
        )}
        {!!person.diagnostics?.length && (
          <details className='ph-diagnostics'>
            <summary>Door activity ({person.diagnostics.length})</summary>
            <p>We couldn’t tell who came or went.</p>
            {person.diagnostics
              .slice()
              .reverse()
              .map(t => (
                <p key={t}>
                  {day.format(t)} · {clock.format(t)}
                </p>
              ))}
          </details>
        )}
      </div>
    </div>
  );
}

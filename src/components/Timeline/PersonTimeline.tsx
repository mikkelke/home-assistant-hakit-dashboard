import { useState } from 'react';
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
  people: readonly { id: string; name: string; passages: readonly Passage[]; diagnostics?: readonly number[] }[];
  initialId: string;
  snapshot: number;
}

const day = new Intl.DateTimeFormat('en-GB', { timeZone: HOME_TIME_ZONE, weekday: 'short', day: 'numeric', month: 'short' });
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: HOME_TIME_ZONE, timeStyle: 'medium' });
const hour = 3600000;
const labels = { home: 'Home', away: 'Away', uncertain: 'Uncertain', pending: 'Pending' };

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
        ? 'Confirmed'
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
        <span>
          {title}
          <small>{subtitle}</small>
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

export function PersonTimeline({ people, initialId, snapshot }: Props) {
  const [id, select] = useState(initialId);
  const person = people.find(p => p.id === id) ?? people[0];
  if (!person) return <p role='status'>No visible residents</p>;
  const events = person.passages.filter(p => p.openedAt <= snapshot).sort((a, b) => a.openedAt - b.openedAt);
  const latest = events.at(-1);
  const phoneOnly = events.filter(e => e.source === 'phone').reverse();
  const current = latest ? state(latest, snapshot) : 'uncertain';
  const today = homeDayStartMs(snapshot);
  const yesterday = homeDayStartMs(today - 1);
  const days = new Map<number, number[]>([[today, []]]);
  for (let i = events.length - 1; i >= 0; --i) {
    if (events[i].source || events[i].direction === 'unknown') continue;
    const start = homeDayStartMs(events[i].openedAt);
    if (!days.has(start)) days.set(start, []);
    days.get(start)!.push(i);
  }

  const from = snapshot - 24 * hour;
  const start = events.filter(p => p.openedAt <= from).length - 1;
  const spans = [events[start], ...events.slice(start + 1)];
  return (
    <div className='person-history'>
      <header>
        Last 7 days{' '}
        <small>
          {day.format(snapshot)} · {formatHomeClock(snapshot)}
        </small>
      </header>
      <div role='group' aria-label='Person'>
        {people.map(p => (
          <button key={p.id} type='button' aria-pressed={p.id === person.id} onClick={() => select(p.id)}>
            {p.name}
          </button>
        ))}
      </div>
      <div className='ph-layout' key={person.id}>
        <section data-state={current} aria-label={person.name}>
          <Icon icon={current === 'home' ? 'mdi:home-outline' : current === 'away' ? 'mdi:home-export-outline' : 'mdi:help'} aria-hidden />
          <h2>{latest?.source && current !== 'uncertain' ? (current === 'home' ? 'On Wi-Fi' : 'Off Wi-Fi') : labels[current]}</h2>
          {latest?.source === 'baseline' ? (
            <p>{current === 'uncertain' ? 'Signal unavailable' : 'Wi-Fi status only'}</p>
          ) : latest ? (
            <p>
              {latest.direction === 'unknown' ? 'Signal gap since' : current === 'home' || current === 'away' ? 'Since' : 'Door opened'}{' '}
              {homeDayStartMs(latest.openedAt) !== today && day.format(latest.openedAt) + ' · '}
              {formatHomeClock(latest.openedAt)}
            </p>
          ) : (
            <p>No passage history</p>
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
            {['home', 'away', 'uncertain'].map(key => (
              <span key={key} data-state={key}>
                {key}
              </span>
            ))}
          </div>
          {spans.some(p => p?.source && p.direction !== 'unknown') && <small className='ph-note'>Dotted periods use Wi-Fi only</small>}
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
                  indexes.map(i => <PassageRow key={events[i].openedAt} event={events[i]} prior={events[i - 1]} snapshot={snapshot} />)
                ) : (
                  <p>No confirmed trips</p>
                )}
              </div>
            </article>
          ))}
          {!!phoneOnly.length && (
            <details className='ph-diagnostics'>
              <summary>Wi-Fi changes without a matching door ({phoneOnly.length})</summary>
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
              <summary>Unconfirmed door signals ({person.diagnostics.length})</summary>
              <p>These signals could not be matched to a single trip.</p>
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
    </div>
  );
}

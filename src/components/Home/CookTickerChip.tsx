import { Icon } from '@iconify/react';
import { cookProgress, nextCookMoment } from '../../cook/moments';
import { isCookActive, isProbeCooking, type CookState } from '../../cook/model';
import { useCookLive } from '../../cook/useCook';
import { formatHomeClock } from '../../energy/homeTime';
import { degrees, PLACE_LABELS } from '../Cook/view';
import { useNowMs } from '../../hooks/useNowMs';

export function CookTickerChip({ state, onOpen }: { state: CookState; onOpen: () => void }) {
  const nowMs = useNowMs();
  const live = useCookLive();
  if (!isCookActive(state) && state.probe.place) {
    const place = PLACE_LABELS[state.probe.place];
    return (
      <button
        type='button'
        className='ticker-chip is-cook-bath'
        onClick={onOpen}
        aria-label={`Probe, ${place} ${degrees(state.probe.core)}`}
      >
        <Icon icon={state.probe.place === 'fridge' ? 'mdi:fridge-outline' : 'mdi:snowflake'} aria-hidden='true' />
        <b>{place}</b>
        <em>{degrees(state.probe.core)}</em>
      </button>
    );
  }
  const moment = nextCookMoment(state, nowMs);
  if (!moment) return null;
  const progress = cookProgress(state, live, nowMs);
  const time =
    moment.atMs != null
      ? `${moment.approximate ? '≈ ' : ''}${formatHomeClock(moment.atMs)}`
      : moment.urgent
        ? ''
        : moment.label === 'No target'
          ? degrees(state.probe.core)
          : '—';
  const tone = moment.alarm ? 'is-cook-alarm' : moment.urgent ? 'is-cook-now' : !isProbeCooking(state) ? 'is-cook-bath' : 'is-cook';
  return (
    <button type='button' className={`ticker-chip ${tone}`} onClick={onOpen} aria-label={`Cook, ${moment.label}${time ? ` ${time}` : ''}`}>
      <Icon
        icon={moment.alarm ? 'mdi:alert-circle-outline' : !isProbeCooking(state) ? 'mdi:pot-steam-outline' : 'mdi:thermometer'}
        aria-hidden='true'
      />
      <b>{moment.label}</b>
      {time && <em>{time}</em>}
      <span className='ticker-fill' aria-hidden='true'>
        <i style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} />
      </span>
    </button>
  );
}

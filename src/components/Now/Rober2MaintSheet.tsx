import { useEffect, useId, useRef, useState } from 'react';
import { useHass } from '@hakit/core';
import { Icon } from '@iconify/react';
import { callService, type Connection } from 'home-assistant-js-websocket';
import { HOME_TIME_ZONE } from '../../config/plan';
import type { HouseUpcomingRow } from '../../home/houseUpcoming';
import { ApplianceSheet } from '../Appliance';
import type { Rober2Maintenance } from './rober2Maintenance';

const RESET_TIMEOUT_MS = 120_000;
const FULL_TOLERANCE_SECONDS = 120;
const ESTIMATE_DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: HOME_TIME_ZONE,
});

type Phase = 'idle' | 'confirm' | 'sending' | 'waiting' | 'verified' | 'already-full' | 'timed-out' | 'unacknowledged' | 'error';

function counterSeconds(state?: string): number | undefined {
  if (!state?.trim()) return undefined;
  const seconds = Number(state);
  return Number.isFinite(seconds) ? seconds : undefined;
}

interface Rober2MaintSheetProps {
  row: HouseUpcomingRow;
  part: Rober2Maintenance;
  isAdmin: boolean;
  onClose: () => void;
}

export function Rober2MaintSheet({ row, part, isAdmin, onClose }: Rober2MaintSheetProps) {
  const connection = useHass(s => s.connection) as Connection | null;
  const buttonState = useHass(s => s.entities[part.button]?.state);
  const hasCounter = useHass(s => counterSeconds(s.entities[part.sensor]?.state) != null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [guideOpen, setGuideOpen] = useState(false);
  const guideId = useId();
  const cancelReset = useRef<(() => void) | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const actionButton = useRef<HTMLButtonElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const nextFocus = useRef<'action' | 'feedback' | null>(null);
  const canReset = Boolean(connection && buttonState && buttonState !== 'unavailable' && hasCounter);
  const estimate = row.atMs == null ? null : ESTIMATE_DATE.format(row.atMs);
  const pending = phase === 'sending' || phase === 'waiting';
  const resetSettled = phase === 'verified' || phase === 'already-full' || phase === 'timed-out' || phase === 'unacknowledged';

  useEffect(() => () => cancelReset.current?.(), []);
  useEffect(() => {
    if (phase === 'confirm') cancelButton.current?.focus();
    if (nextFocus.current === 'action' || (phase === 'error' && (nextFocus.current || document.activeElement === feedback.current))) {
      actionButton.current?.focus();
    } else if (nextFocus.current === 'feedback') {
      feedback.current?.focus();
    }
    nextFocus.current = null;
  }, [phase]);

  async function reset() {
    const baseline = counterSeconds(useHass.getState().entities[part.sensor]?.state);
    if (!isAdmin || !canReset || !connection || baseline == null || cancelReset.current) return;
    const nearFull = part.full - FULL_TOLERANCE_SECONDS;
    nextFocus.current = 'feedback';
    if (baseline >= nearFull && baseline <= part.full) {
      setPhase('already-full');
      return;
    }

    let acknowledged = false;
    const observe = (state: ReturnType<typeof useHass.getState>) => {
      const current = counterSeconds(state.entities[part.sensor]?.state);
      if (acknowledged && current != null && current >= nearFull && current <= part.full && current > baseline) {
        finish('verified');
      }
    };
    const finish = (result: Phase) => {
      if (cancelReset.current !== stop) return;
      stop();
      setPhase(result);
    };
    const unsubscribe = useHass.subscribe(observe);
    const timeout = setTimeout(() => finish(acknowledged ? 'timed-out' : 'unacknowledged'), RESET_TIMEOUT_MS);
    const stop = () => {
      unsubscribe();
      clearTimeout(timeout);
      cancelReset.current = null;
    };
    cancelReset.current = stop;
    setPhase('sending');

    try {
      await callService(connection, 'button', 'press', undefined, { entity_id: part.button });
      if (cancelReset.current !== stop) return;
      acknowledged = true;
      observe(useHass.getState());
      if (cancelReset.current === stop) setPhase('waiting');
    } catch {
      finish('error');
    }
  }

  return (
    <ApplianceSheet
      accentClassName='maint-sheet rober2-maint-sheet'
      glyphIcon={row.icon}
      title={row.title}
      historyKey='now-maint'
      onClose={onClose}
    >
      <div className='rober2-maint-body'>
        {phase !== 'verified' && phase !== 'already-full' && (
          <p className='rober2-maint-task'>{estimate ? `${part.task} is expected around ${estimate}.` : `${part.task} is due.`}</p>
        )}
        {row.steps.length > 0 && (
          <div className='rober2-maint-instructions'>
            <button
              type='button'
              className='rober2-maint-disclosure'
              aria-expanded={guideOpen}
              aria-controls={guideId}
              onClick={() => setGuideOpen(!guideOpen)}
            >
              {part.task} instructions
              <Icon icon={guideOpen ? 'mdi:chevron-up' : 'mdi:chevron-down'} aria-hidden='true' />
            </button>
            <div className='maint-guide rober2-maint-guide' id={guideId} hidden={!guideOpen}>
              {row.warn && (
                <p className='maint-warn'>
                  <Icon icon='mdi:alert-outline' aria-hidden='true' />
                  {row.warn}
                </p>
              )}
              <ol className='maint-steps'>
                {row.steps.map(step => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
          </div>
        )}
        {isAdmin && (
          <div className='rober2-maint-action'>
            {!pending && !resetSettled && !canReset && (
              <p className='rober2-maint-message' role='status'>
                Counter reset is unavailable. Check that Rober2 is connected to Home Assistant.
              </p>
            )}
            {(phase === 'idle' || phase === 'error') && (
              <button
                type='button'
                className='maint-btn is-primary'
                ref={actionButton}
                disabled={!canReset}
                onClick={() => setPhase('confirm')}
              >
                <Icon icon='mdi:check' aria-hidden='true' />
                {part.action}
              </button>
            )}
            {phase === 'confirm' && (
              <div className='maint-confirm' role='group' aria-label='Confirm counter reset'>
                <p className='maint-ask'>This starts the maintenance counter over on Rober2.</p>
                <div className='maint-actions'>
                  <button
                    type='button'
                    className='maint-btn is-ghost'
                    ref={cancelButton}
                    onClick={() => {
                      nextFocus.current = 'action';
                      setPhase('idle');
                    }}
                  >
                    Cancel
                  </button>
                  <button type='button' className='maint-btn is-primary' disabled={!canReset} onClick={reset}>
                    Reset counter
                  </button>
                </div>
              </div>
            )}
            <div role='status' className='rober2-maint-feedback' ref={feedback} tabIndex={pending || resetSettled ? 0 : -1}>
              {pending && (
                <p className='rober2-maint-message'>
                  <Icon icon='mdi:loading' className='appliance-spin' aria-hidden='true' />
                  {phase === 'sending' ? 'Sending the reset to Rober2…' : 'Reset sent. Waiting for the counter to update…'}
                </p>
              )}
              {phase === 'verified' && (
                <p className='rober2-maint-message is-verified'>
                  <Icon icon='mdi:check-circle-outline' aria-hidden='true' />
                  {part.completed}
                </p>
              )}
              {phase === 'already-full' && <p className='rober2-maint-message'>Rober2’s counter is already full.</p>}
              {phase === 'timed-out' && (
                <p className='rober2-maint-message'>
                  Reset sent. Rober2’s counter did not update in time. Check it again before sending another reset.
                </p>
              )}
              {phase === 'unacknowledged' && (
                <p className='rober2-maint-message'>Home Assistant timed out. Check Rober2’s counter before sending another reset.</p>
              )}
            </div>
            {phase === 'error' && (
              <p className='maint-error' role='alert'>
                <Icon icon='mdi:alert-circle-outline' aria-hidden='true' />
                Home Assistant could not reset the counter. Check Rober2 and try again.
              </p>
            )}
          </div>
        )}
      </div>
    </ApplianceSheet>
  );
}

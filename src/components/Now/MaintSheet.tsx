import { useId, useState } from 'react';
import { useHass } from '@hakit/core';
import { Icon } from '@iconify/react';
import { callService, type Connection } from 'home-assistant-js-websocket';
import type { HouseUpcomingRow } from '../../home/houseUpcoming';
import { fireHaEvent } from '../../utils/haEvents';
import { ApplianceSheet } from '../Appliance';
import '../Appliance/Appliance.css';
import { plantPhoto } from './plantPhotos';
import { PlantSoilChart } from './PlantSoilChart';
import './MaintSheet.css';

/** The events HouseUpcoming listens for, with the row's id as `row`. HA lets only an admin fire them. */
export const DONE_EVENT = 'house_upcoming_done';
export const UNDO_EVENT = 'house_upcoming_undo';
const ROBER2_RESET_BUTTONS = new Map([
  ['maint:rober2:sensor', 'button.rober2_reset_sensor_consumable'],
  ['maint:rober2:filter', 'button.rober2_reset_air_filter_consumable'],
  ['maint:rober2:main_brush', 'button.rober2_reset_main_brush_consumable'],
  ['maint:rober2:side_brush', 'button.rober2_reset_side_brush_consumable'],
]);

/** idle: the Done button. confirm: asked once more, so a stray tap changes nothing. sending and undoing: the
 * request is on its way. done: it went through, and logged tasks offer Undo. */
type Phase = 'idle' | 'confirm' | 'sending' | 'done' | 'undoing';

/** The place in a plant row's `info` of the line that says where the plant stands; the line before it says what it looks like. */
const WHERE_LINE = 1;

export interface MaintSheetProps {
  /** The live row: it changes under the sheet once HouseUpcoming has taken a Done. */
  row: HouseUpcomingRow;
  isAdmin: boolean;
  onClose: () => void;
  /** A plant row's soil sensor and last watering: the sheet charts the soil a day either side of it, or the last day when
   * no watering is known. */
  soil?: { entity: string; wateredMs: number | null } | null;
}

/** Maintenance details, its guide, and confirmation for tasks that can be completed here. */
export function MaintSheet({ row, isAdmin, onClose, soil }: MaintSheetProps) {
  const resetButton = ROBER2_RESET_BUTTONS.get(row.id);
  const connection = useHass(s => s.connection) as Connection | null;
  const resetButtonState = useHass(s => (resetButton ? s.entities[resetButton]?.state : undefined));
  const [phase, setPhase] = useState<Phase>('idle');
  const [failed, setFailed] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const guideId = useId();
  const canDone = isAdmin && (row.tapDone || resetButton != null);
  const photo = row.photo ? plantPhoto(row.photo) : undefined;
  const [openedMs] = useState(() => Date.now());

  const send = async (event: string, going: Phase, arrived: Phase, back: Phase) => {
    setPhase(going);
    setFailed(false);
    try {
      if (resetButton) {
        if (!connection || !resetButtonState || resetButtonState === 'unavailable') {
          throw new Error('Rober2 reset button is unavailable');
        }
        await callService(connection, 'button', 'press', undefined, { entity_id: resetButton });
      } else {
        await fireHaEvent(connection, event, { row: row.id });
      }
      setPhase(arrived);
    } catch {
      setPhase(back);
      setFailed(true);
    }
  };

  return (
    <ApplianceSheet accentClassName='maint-sheet' glyphIcon={row.icon} title={row.title} historyKey='now-maint' onClose={onClose}>
      <div className='maint-body'>
        {photo && <img className='maint-photo' src={photo} alt='' loading='lazy' decoding='async' />}
        {row.detail && <p className='maint-detail'>{row.detail}</p>}
        {soil && <PlantSoilChart entity={soil.entity} atMs={soil.wateredMs ?? openedMs} name={row.title} />}
        {row.items.length > 0 && (
          <ul className='maint-items'>
            {row.items.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        )}
        {row.info.length > 0 && (
          <ul className='maint-info'>
            {row.info.map((line, index) => {
              const where = row.photo != null && index === WHERE_LINE;
              return (
                <li key={line} className={where ? 'is-where' : undefined}>
                  {where && <Icon icon='mdi:map-marker-outline' aria-hidden='true' />}
                  {line}
                </li>
              );
            })}
          </ul>
        )}
        {row.steps.length > 0 && (
          <>
            <button
              type='button'
              className='maint-how'
              onClick={() => setGuideOpen(open => !open)}
              aria-expanded={guideOpen}
              aria-controls={guideId}
            >
              <Icon icon='mdi:information-outline' aria-hidden='true' />
              How to
              <Icon icon={guideOpen ? 'mdi:chevron-up' : 'mdi:chevron-down'} aria-hidden='true' />
            </button>
            {guideOpen && (
              <div id={guideId} className='maint-guide'>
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
            )}
          </>
        )}
        {canDone && phase === 'idle' && (
          <button type='button' className='maint-btn is-primary' onClick={() => setPhase('confirm')}>
            <Icon icon='mdi:check' aria-hidden='true' />
            {row.id === 'maint:rober2:sensor' ? 'Cleaned' : 'Done'}
          </button>
        )}
        {canDone && phase === 'confirm' && (
          <div className='maint-confirm' role='group' aria-label='Confirm done'>
            <p className='maint-ask'>
              {resetButton ? 'Permanently reset this maintenance counter on Rober2?' : 'Mark it done? The count starts over.'}
            </p>
            <div className='maint-actions'>
              <button type='button' className='maint-btn is-ghost' onClick={() => setPhase('idle')}>
                Cancel
              </button>
              <button type='button' className='maint-btn is-primary' onClick={() => send(DONE_EVENT, 'sending', 'done', 'idle')}>
                <Icon icon='mdi:check-bold' aria-hidden='true' />
                {resetButton ? 'Yes, reset counter' : 'Yes, done'}
              </button>
            </div>
          </div>
        )}
        {canDone && (phase === 'sending' || phase === 'undoing') && (
          <button type='button' className='maint-btn is-primary' disabled aria-busy='true'>
            <Icon icon='mdi:loading' className='appliance-spin' aria-hidden='true' />
            {resetButton ? 'Resetting counter' : phase === 'sending' ? 'Marking done' : 'Undoing'}
          </button>
        )}
        {canDone && phase === 'done' && (
          <div className='maint-done' role='status'>
            <span className='maint-done-text'>
              <Icon icon='mdi:check-circle-outline' aria-hidden='true' />
              {resetButton ? 'Counter reset requested' : 'Marked done'}
            </span>
            {!resetButton && (
              <button type='button' className='maint-btn is-ghost' onClick={() => send(UNDO_EVENT, 'undoing', 'idle', 'done')}>
                <Icon icon='mdi:undo' aria-hidden='true' />
                Undo
              </button>
            )}
          </div>
        )}
        {failed && (
          <p className='maint-error' role='alert'>
            <Icon icon='mdi:alert-circle-outline' aria-hidden='true' />
            Home Assistant did not take that. Try again.
          </p>
        )}
      </div>
    </ApplianceSheet>
  );
}

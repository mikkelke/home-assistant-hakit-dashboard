import { useEffect, useRef, useState } from 'react';
import { Icon } from '@iconify/react';
import { HOUSEHOLD } from '../../home/household';
import {
  applianceOwnerLabel,
  saveApplianceOwner,
  type ApplianceOwner,
  type ApplianceOwnerKind,
  type ApplianceOwnerState,
} from './applianceOwner';

const SAVE_TIMEOUT_MS = 8000;
const SAVE_ERROR = 'Could not confirm the owner. Try saving again.';

interface ApplianceOwnerFormProps {
  appliance: ApplianceOwnerKind;
  initial: ApplianceOwnerState;
  current: ApplianceOwnerState | undefined;
  requestClose: () => void;
}

export function ApplianceOwnerForm({ appliance, initial, current, requestClose }: ApplianceOwnerFormProps) {
  const [selection, setSelection] = useState(initial.owner);
  const [pendingId, setPendingId] = useState<string>();
  const [saveError, setSaveError] = useState('');
  const activeRequest = useRef<symbol>(undefined);
  const lastRequest = useRef<{ owner: ApplianceOwner; id: string }>(undefined);

  const sameCycle = current?.cycleId === initial.cycleId;
  const saved = Boolean(pendingId && sameCycle && current?.requestId === pendingId && current.owner === selection);
  const changed = !sameCycle || current.revision !== initial.revision;

  useEffect(() => {
    if (!pendingId) return;
    if (saved) {
      requestClose();
      return;
    }
    if (changed) return;

    const timer = window.setTimeout(() => {
      activeRequest.current = undefined;
      setPendingId(undefined);
      setSaveError(SAVE_ERROR);
    }, SAVE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [changed, pendingId, requestClose, saved]);

  useEffect(
    () => () => {
      activeRequest.current = undefined;
    },
    []
  );

  function save() {
    if (activeRequest.current || changed || !selection || selection === current.owner) return;

    // The owner may already be durable even if HA never delivered the state update.
    // Retrying the same selection lets the monitor acknowledge its original write.
    if (lastRequest.current?.owner !== selection) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      const prefix = appliance === 'washer' ? 'wash' : appliance;
      const id = `${prefix}-${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`;
      lastRequest.current = { owner: selection, id };
    }
    const requestId = lastRequest.current.id;
    const attempt = Symbol();
    activeRequest.current = attempt;
    setPendingId(requestId);
    setSaveError('');
    void saveApplianceOwner(appliance, initial, selection, requestId).catch(() => {
      if (activeRequest.current !== attempt) return;
      activeRequest.current = undefined;
      setPendingId(undefined);
      setSaveError(SAVE_ERROR);
    });
  }

  const cycleLabel = appliance === 'washer' ? 'wash' : 'cycle';
  const notifications = appliance === 'dishwasher' ? 'Phone notifications' : 'Live activity and phone notifications';
  const error = !sameCycle
    ? `The ${cycleLabel} has changed. Close this sheet and select the owner again.`
    : changed && !saved
      ? 'The owner changed. Close this sheet and open it again.'
      : saveError;

  function select(owner: ApplianceOwner) {
    setSelection(owner);
    setSaveError('');
  }

  return (
    <>
      <div role='group' aria-label='Recipient'>
        {HOUSEHOLD.map(({ key, name }) => (
          <button
            key={key}
            type='button'
            className='appliance-sheet-row appliance-owner-option'
            aria-pressed={selection === key}
            disabled={Boolean(pendingId) || changed}
            onClick={() => select(key)}
          >
            <span>{name}</span>
            {selection === key && <Icon icon='mdi:check' className='appliance-sheet-check' aria-hidden='true' />}
          </button>
        ))}
      </div>
      <p className='appliance-owner-hint'>
        {selection ? `${notifications} go to ${applianceOwnerLabel(selection)}.` : `Choose who should get updates for this ${cycleLabel}.`}
      </p>
      {error && (
        <p className='appliance-owner-error' role='alert'>
          {error}
        </p>
      )}
      <button
        type='button'
        className='appliance-chip on appliance-owner-save'
        disabled={Boolean(pendingId) || changed || !selection || selection === current.owner}
        onClick={save}
      >
        {pendingId && (!changed || saved) ? 'Saving…' : 'Save'}
      </button>
    </>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Icon } from '@iconify/react';
import { WASH_OWNERS, saveWashOwner, washOwnerLabel, type WashOwner, type WashOwnerState } from './washerOwner';

const SAVE_TIMEOUT_MS = 8000;
const SAVE_ERROR = 'Could not confirm the owner. Try saving again.';

interface WasherOwnerSheetProps {
  initial: WashOwnerState;
  current: WashOwnerState | undefined;
  requestClose: () => void;
}

export function WasherOwnerSheet({ initial, current, requestClose }: WasherOwnerSheetProps) {
  const [selection, setSelection] = useState(initial.owner);
  const [pendingId, setPendingId] = useState<string>();
  const [saveError, setSaveError] = useState('');
  const activeRequest = useRef<symbol>(undefined);
  const lastRequest = useRef<{ owner: WashOwner; id: string }>(undefined);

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
      const id = `wash-${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`;
      lastRequest.current = { owner: selection, id };
    }
    const requestId = lastRequest.current.id;
    const attempt = Symbol();
    activeRequest.current = attempt;
    setPendingId(requestId);
    setSaveError('');
    void saveWashOwner(initial, selection, requestId).catch(() => {
      if (activeRequest.current !== attempt) return;
      activeRequest.current = undefined;
      setPendingId(undefined);
      setSaveError(SAVE_ERROR);
    });
  }

  const error = !sameCycle
    ? 'The wash has changed. Close this sheet and select the owner again.'
    : changed && !saved
      ? 'The owner changed. Close this sheet and open it again.'
      : saveError;

  function select(owner: WashOwner) {
    setSelection(owner);
    setSaveError('');
  }

  return (
    <>
      <div role='group' aria-label='Recipient'>
        {WASH_OWNERS.map(({ key, label }) => (
          <button
            key={key}
            type='button'
            className='appliance-sheet-row washer-recipient-option'
            aria-pressed={selection === key}
            disabled={Boolean(pendingId) || changed}
            onClick={() => select(key)}
          >
            <span>{label}</span>
            {selection === key && <Icon icon='mdi:check' className='appliance-sheet-check' aria-hidden='true' />}
          </button>
        ))}
      </div>
      <p className='washer-recipient-hint'>
        {selection
          ? `Live activity and phone notifications go to ${washOwnerLabel(selection)}.`
          : 'Choose who should get updates for this wash.'}
      </p>
      {error && (
        <p className='washer-recipient-error' role='alert'>
          {error}
        </p>
      )}
      <button
        type='button'
        className='appliance-chip on washer-recipient-save'
        disabled={Boolean(pendingId) || changed || !selection || selection === current.owner}
        onClick={save}
      >
        {pendingId && (!changed || saved) ? 'Saving…' : 'Save'}
      </button>
    </>
  );
}

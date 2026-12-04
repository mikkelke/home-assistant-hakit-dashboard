import { useState } from 'react';
import { ApplianceChip } from './ApplianceControls';
import { ApplianceOwnerForm } from './ApplianceOwnerForm';
import { ApplianceSheet } from './ApplianceSheet';
import type { ApplianceState } from './applianceFormat';
import { applianceOwnerLabel, readApplianceOwner, type ApplianceOwnerKind, type ApplianceOwnerState } from './applianceOwner';

const OWNER_ICON = 'mdi:account-outline';

export function useApplianceOwner(
  appliance: ApplianceOwnerKind,
  accentClassName: string,
  state: ApplianceState,
  attributes: Record<string, unknown>
) {
  const [initial, setInitial] = useState<ApplianceOwnerState>();
  const current = readApplianceOwner(appliance, state, attributes);
  const title = appliance === 'dryer' ? 'Dry for' : 'Wash for';
  const name = applianceOwnerLabel(current?.owner);

  const chip = current && (
    <ApplianceChip label={name} ariaLabel={`${title}: ${name}`} icon={OWNER_ICON} isInteractive onClick={() => setInitial(current)} />
  );
  const sheet = initial && (
    <ApplianceSheet
      accentClassName={accentClassName}
      glyphIcon={OWNER_ICON}
      title={title}
      historyKey={`${appliance}-owner`}
      onClose={() => setInitial(undefined)}
    >
      {requestClose => <ApplianceOwnerForm appliance={appliance} initial={initial} current={current} requestClose={requestClose} />}
    </ApplianceSheet>
  );
  return { chip, sheet };
}

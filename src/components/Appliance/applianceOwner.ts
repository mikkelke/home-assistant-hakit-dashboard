import { useHass } from '@hakit/core';
import { HOUSEHOLD, type HouseholdMember } from '../../home/household';
import type { ApplianceState } from './applianceFormat';

export type ApplianceOwnerKind = 'washer' | 'dryer' | 'dishwasher';
export type ApplianceOwner = HouseholdMember['key'];

export interface ApplianceOwnerState {
  cycleId: string;
  owner: ApplianceOwner | undefined;
  revision: number;
  requestId: unknown;
}

export function applianceOwnerLabel(owner: ApplianceOwner | undefined): string {
  return HOUSEHOLD.find(person => person.key === owner)?.name ?? 'Unassigned';
}

export function readApplianceOwner(
  appliance: ApplianceOwnerKind,
  state: ApplianceState,
  attributes: Record<string, unknown>
): ApplianceOwnerState | undefined {
  if (state !== 'Running' && state !== 'Paused' && state !== 'Unemptied') return undefined;
  // Washer keeps its existing dashboard contract while the dryer and dishwasher use cycle_owner.
  const prefix = appliance === 'washer' ? 'wash_owner' : 'cycle_owner';
  const cycleId = attributes[`${prefix}_cycle_id`];
  if (typeof cycleId !== 'string' || !cycleId) return undefined;

  const owner = attributes[prefix] || attributes.started_by;
  const revision = attributes[`${prefix}_revision`];
  return {
    cycleId,
    owner: HOUSEHOLD.find(person => person.key === owner)?.key,
    revision: typeof revision === 'number' ? revision : 0,
    requestId: attributes[`${prefix}_request_id`],
  };
}

export async function saveApplianceOwner(
  appliance: ApplianceOwnerKind,
  cycle: ApplianceOwnerState,
  owner: ApplianceOwner,
  requestId: string
): Promise<void> {
  const connection = useHass.getState().connection;
  if (!connection) throw new Error('Not connected to Home Assistant');

  await connection.sendMessagePromise({
    type: 'call_service',
    domain: 'script',
    service: `${appliance}_set_owner`,
    service_data: { cycle_id: cycle.cycleId, owner, request_id: requestId, revision: cycle.revision },
  });
}

import { useHass } from '@hakit/core';
import { HOUSEHOLD, type HouseholdMember } from '../../home/household';

export type WashOwner = HouseholdMember['key'];

export interface WashOwnerState {
  cycleId: string;
  owner: WashOwner | undefined;
  revision: number;
  requestId: unknown;
}

export const WASH_OWNERS = HOUSEHOLD.map(({ key, name }) => ({ key, label: key === 'kristine' ? 'Kri' : name }));

export function washOwnerLabel(owner: WashOwner | undefined): string {
  return WASH_OWNERS.find(person => person.key === owner)?.label ?? 'Unassigned';
}

export function readWashOwner(attributes: Record<string, unknown>): WashOwnerState | undefined {
  const cycleId = attributes.wash_owner_cycle_id;
  if (typeof cycleId !== 'string' || !cycleId) return undefined;

  const owner = attributes.wash_owner || attributes.started_by;
  const revision = attributes.wash_owner_revision;
  return {
    cycleId,
    owner: WASH_OWNERS.find(person => person.key === owner)?.key,
    revision: typeof revision === 'number' ? revision : 0,
    requestId: attributes.wash_owner_request_id,
  };
}

export async function saveWashOwner(cycle: WashOwnerState, owner: WashOwner, requestId: string): Promise<void> {
  const connection = useHass.getState().connection;
  if (!connection) throw new Error('Not connected to Home Assistant');

  await connection.sendMessagePromise({
    type: 'call_service',
    domain: 'script',
    service: 'washer_set_owner',
    service_data: { cycle_id: cycle.cycleId, owner, request_id: requestId, revision: cycle.revision },
  });
}

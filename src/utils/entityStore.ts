import type { HassEntities } from '../types';

type Entity = HassEntities[string];
interface EntityState {
  entities: HassEntities;
}
type SetState = (update: (state: EntityState) => EntityState | (EntityState & { lastUpdated: number; ready: true })) => void;

/** The store takes new entities at most this often. */
export const ENTITY_INTERVAL_MS = 200;

/**
 * `setEntities` of `@hakit/core`'s store, put in place by the build. Home Assistant sends a frame per state change and
 * the library copied its whole entity map for each one. Every frame carries the complete map, so only the newest one
 * within the interval is stored; the first after a quiet interval goes straight in.
 */
export function entitySetter(set: SetState, isEqual: (a: Entity, b: Entity) => boolean) {
  let latest: HassEntities = {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let storedAt = -Infinity;

  const store = () => {
    timer = undefined;
    storedAt = performance.now();
    set(state => {
      let entities: HassEntities | undefined;
      for (const id in latest) {
        const next = latest[id];
        const previous = state.entities[id];
        if (previous === next || (previous && isEqual(previous, next))) continue;
        entities ??= { ...state.entities };
        entities[id] = next;
      }
      return entities ? { entities, lastUpdated: Date.now(), ready: true } : state;
    });
  };

  return (entities: HassEntities) => {
    latest = entities;
    if (timer !== undefined) return;
    const wait = storedAt + ENTITY_INTERVAL_MS - performance.now();
    if (wait <= 0) store();
    else timer = setTimeout(store, wait);
  };
}

import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useHass } from '@hakit/core';
import { HOUSEHOLD } from '../../home/household';
import { useNowMs } from '../../hooks/useNowMs';
import { useTrackedEntities } from '../../hooks/useTrackedEntities';
import { APARTMENT_DOOR_OPEN_ENTITY } from '../../config/entities';
import { PersonTimeline } from './PersonTimeline';
import { readPersonHistory } from './personHistory';
import { PresenceContext, currentPresence } from './presence';

type Snapshot = { people: Awaited<ReturnType<typeof readPersonHistory>>; at: number };

export function PresenceProvider({ children }: { children: ReactNode }) {
  const connection = useHass(s => s.connection);
  const entities = useTrackedEntities();
  const now = useNowMs();
  const visible = HOUSEHOLD.filter(m => entities[m.personEntityId])
    .map(m => m.personEntityId)
    .join(',');
  const members = useMemo(() => HOUSEHOLD.filter(m => visible.split(',').includes(m.personEntityId)), [visible]);
  const revision = [...members.map(m => m.personEntityId), APARTMENT_DOOR_OPEN_ENTITY, 'sensor.door_entry']
    .map(id => [entities[id]?.state, entities[id]?.last_updated].join(':'))
    .join('|');
  const [data, setData] = useState<Snapshot & { visible: string; connection: typeof connection }>();
  const [failed, setFailed] = useState(false);
  const [viewing, setViewing] = useState(false);
  const priorRevision = useRef(revision);
  const snapshot = data?.connection === connection && data?.visible === visible ? data : undefined;
  useEffect(() => {
    if (!connection || !members.length) return;
    const changed = priorRevision.current !== revision;
    priorRevision.current = revision;
    let active = true;
    let timer: number;
    let pending = false;
    let followUp = changed;
    async function update() {
      if (!connection || !active || pending || document.hidden) return;
      pending = true;
      const at = Date.now();
      let delay = followUp ? 10000 : viewing ? 60000 : 15 * 60000;
      followUp = false;
      try {
        const people = await readPersonHistory(connection, members, at);
        if (active) {
          setData({ people, at, visible, connection });
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
        delay = 60000;
      } finally {
        pending = false;
        if (active) timer = window.setTimeout(update, delay);
      }
    }
    function refresh() {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(update, changed ? 1500 : 0);
    }
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [connection, members, visible, revision, viewing]);
  const offline = !connection || failed;
  const people = (snapshot?.people ?? []).map(person => ({
    ...person,
    current: offline
      ? ('uncertain' as const)
      : currentPresence(
          person,
          entities[person.id],
          Math.max(now, snapshot?.at ?? 0),
          entities[person.roomId],
          entities[APARTMENT_DOOR_OPEN_ENTITY]
        ),
  }));
  return (
    <PresenceContext.Provider value={{ people, at: snapshot?.at, connection: connection ?? undefined, offline, setViewing }}>
      {children}
    </PresenceContext.Provider>
  );
}

export default function ResidentHistory({ initialId, visible }: { initialId: string; visible: string }) {
  const context = useContext(PresenceContext);
  const setViewing = context?.setViewing;
  useEffect(() => {
    setViewing?.(true);
    return () => setViewing?.(false);
  }, [setViewing]);
  const members = HOUSEHOLD.filter(m => visible.split(',').includes(m.personEntityId));
  return (
    <PersonTimeline
      initialId={initialId}
      connection={context?.connection}
      people={context?.at != null ? context.people : members.map(m => ({ id: m.personEntityId, name: m.name, passages: [] }))}
      snapshot={context?.at}
      offline={context?.offline ?? true}
    />
  );
}

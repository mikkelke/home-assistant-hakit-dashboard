import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useHass } from '@hakit/core';
import { LANDING_AREA } from '../../home/eventDetail';
import { HOUSEHOLD } from '../../home/household';
import { useNowMs } from '../../hooks/useNowMs';
import { useTrackedEntities } from '../../hooks/useTrackedEntities';
import { APARTMENT_DOOR_OPEN_ENTITY, FRONT_DOOR_LOCK_ENTITY, YALE_OPERATOR_ENTITY } from '../../config/entities';
import { PersonTimeline } from './PersonTimeline';
import { readPersonHistory, roomSensor } from './personHistory';
import { isFar } from './gps';
import { maxLostMs } from './phoneLost';
import { PresenceContext, currentPresence, liveResident } from './presence';

type Snapshot = { people: Awaited<ReturnType<typeof readPersonHistory>>; at: number };

export function PresenceProvider({ children }: { children: ReactNode }) {
  const connection = useHass(s => s.connection);
  const entities = useTrackedEntities();
  const now = useNowMs();
  const visible = HOUSEHOLD.filter(m => entities[m.personEntityId])
    .map(m => m.personEntityId)
    .join(',');
  const members = useMemo(() => HOUSEHOLD.filter(m => visible.split(',').includes(m.personEntityId)), [visible]);
  const home = entities['zone.home']?.attributes;
  const revision = [...members.map(m => m.personEntityId), APARTMENT_DOOR_OPEN_ENTITY, FRONT_DOOR_LOCK_ENTITY, YALE_OPERATOR_ENTITY]
    .map(id => [entities[id]?.state, entities[id]?.last_changed].join(':'))
    .concat(String(entities['sensor.door_entry']?.attributes.decided_at))
    .concat(
      members
        .filter(m => entities[m.personEntityId]?.state === 'not_home')
        .map(m => [entities[roomSensor(m)]?.state === LANDING_AREA, isFar(entities[m.gpsEntityId]?.attributes, home)].join(':'))
    )
    .join('|');
  const [data, setData] = useState<Snapshot & { visible: string; connection: typeof connection }>();
  const [failed, setFailed] = useState(false);
  const [viewing, setViewing] = useState(false);
  const request = useRef<(delay: number) => void>(() => {});
  const viewingRef = useRef(false);
  const homeRef = useRef(home);
  useEffect(() => {
    homeRef.current = home;
  }, [home]);
  const snapshot = data?.connection === connection && data?.visible === visible ? data : undefined;
  useEffect(() => {
    if (!connection || !members.length) return;
    let active = true;
    let timer: number;
    let due = Infinity;
    let pending = false;
    let queued = false;
    function schedule(delay: number) {
      if (!active || document.hidden || Date.now() + delay >= due) return;
      window.clearTimeout(timer);
      due = Date.now() + delay;
      timer = window.setTimeout(update, delay);
    }
    async function update() {
      due = Infinity;
      if (!connection || !active || document.hidden) return;
      if (pending) {
        queued = true;
        return;
      }
      pending = true;
      const at = Date.now();
      let delay = 15 * 60000;
      try {
        const people = await readPersonHistory(connection, members, at, homeRef.current);
        for (const person of people) {
          const latest = person.passages.at(-1);
          if (latest?.source === 'phone' && latest.direction === 'entered' && latest.openedAt + 120000 > at)
            delay = Math.min(delay, latest.openedAt + 121000 - at);
          if (person.lost && !person.lost.moved && person.lost.until <= at && at < person.lost.at + maxLostMs)
            delay = Math.min(delay, 60000);
        }
        if (active) {
          setData({ people, at, visible, connection });
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
        delay = 60000;
      } finally {
        pending = false;
        schedule(queued ? 0 : viewingRef.current ? Math.min(delay, 60000) : delay);
        queued = false;
      }
    }
    function refresh() {
      if (!document.hidden) schedule(0);
    }
    request.current = schedule;
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [connection, members, visible]);
  useEffect(() => {
    // Recorder can commit a few seconds after the live entity changed.
    request.current(6000);
  }, [revision]);
  useEffect(() => {
    viewingRef.current = viewing;
    if (viewing) request.current(0);
  }, [viewing]);
  const offline = !connection || failed;
  const residents = snapshot?.people ?? members.map(m => liveResident(m, entities[m.personEntityId], entities[APARTMENT_DOOR_OPEN_ENTITY]));
  const people = residents.map(person => ({
    ...person,
    current: offline
      ? ('uncertain' as const)
      : currentPresence(
          person,
          entities[person.id],
          Math.max(now, snapshot?.at ?? 0),
          entities[person.roomId],
          isFar(entities[person.gpsId]?.attributes, home),
          entities[APARTMENT_DOOR_OPEN_ENTITY],
          entities[FRONT_DOOR_LOCK_ENTITY]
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

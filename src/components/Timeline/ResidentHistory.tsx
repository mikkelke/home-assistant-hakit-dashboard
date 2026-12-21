import { useEffect, useMemo, useState } from 'react';
import { useHass } from '@hakit/core';
import { HOUSEHOLD } from '../../home/household';
import { PersonTimeline } from './PersonTimeline';
import { readPersonHistory } from './personHistory';

type Snapshot = { people: Awaited<ReturnType<typeof readPersonHistory>>; at: number };

export default function ResidentHistory({ initialId, visible }: { initialId: string; visible: string }) {
  const connection = useHass(s => s.connection);
  const [data, setData] = useState<Snapshot>();
  const [failed, setFailed] = useState(false);
  const members = useMemo(() => HOUSEHOLD.filter(m => visible.split(',').includes(m.personEntityId)), [visible]);
  useEffect(() => {
    if (!connection) return;
    let active = true;
    let timer: number;
    async function update() {
      if (!connection || !active) return;
      const at = Date.now();
      try {
        const people = await readPersonHistory(connection, members, at);
        if (active) {
          setData({ people, at });
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
      }
      if (active) timer = window.setTimeout(update, 60000);
    }
    void update();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [connection, members]);
  const offline = !connection || failed;
  return (
    <PersonTimeline
      initialId={initialId}
      connection={connection ?? undefined}
      people={data?.people ?? members.map(m => ({ id: m.personEntityId, name: m.name, passages: [] }))}
      snapshot={data?.at}
      offline={offline}
    />
  );
}

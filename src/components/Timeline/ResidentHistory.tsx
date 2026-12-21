import { useEffect, useState } from 'react';
import { useHass } from '@hakit/core';
import { HOUSEHOLD } from '../../home/household';
import { PersonTimeline } from './PersonTimeline';
import { readPersonHistory } from './personHistory';

type Snapshot = { people: Awaited<ReturnType<typeof readPersonHistory>>; at: number };

export default function ResidentHistory({ initialId, visible }: { initialId: string; visible: string }) {
  const connection = useHass(s => s.connection);
  const [data, setData] = useState<Snapshot>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!connection) return;
    let active = true;
    let timer: number;
    const members = HOUSEHOLD.filter(m => visible.split(',').includes(m.personEntityId));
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
  }, [connection, visible]);
  if (!connection || (failed && !data)) return <p role='status'>History unavailable. Retrying…</p>;
  if (!data) return <p role='status'>Loading timeline…</p>;
  return (
    <>
      {failed && <p role='status'>Last update failed. Showing saved history.</p>}
      <PersonTimeline initialId={initialId} people={data.people} snapshot={data.at} />
    </>
  );
}

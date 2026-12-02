import { useState } from 'react';
import { Icon } from '@iconify/react';
import type { HouseUpcomingRow } from '../../home/houseUpcoming';
import { useDueRows } from '../../hooks/useDueRows';
import { useViewer } from '../../hooks/useViewer';
import { MaintSheet } from '../Now/MaintSheet';
import { rober2Maintenance } from '../Now/rober2Maintenance';

/** What needs doing in the room: its due `sensor.house_upcoming` rows, one chip each, that the viewer sees. A chip opens the
 * maintenance sheet the Now timeline opens, with Done where the row has it. */
export function RoomTodo({ areaId }: { areaId: string }) {
  const viewer = useViewer();
  const rows = useDueRows().filter(row => row.areaId === areaId);
  const [selection, setSelection] = useState<string | HouseUpcomingRow | null>(null);
  const openId = typeof selection === 'string' ? selection : selection?.id;
  const fallback = typeof selection === 'object' && viewer.isAdmin === true ? selection : null;
  const open = rows.find(row => row.id === openId) ?? fallback;
  return (
    <>
      {rows.length > 0 && (
        <section className='room-todo' aria-label='To do'>
          <span className='room-todo-label'>To do</span>
          <ul className='room-todo-list'>
            {rows.map(row => (
              <li key={row.id}>
                <button type='button' className='room-todo-chip' onClick={() => setSelection(rober2Maintenance(row.id) ? row : row.id)}>
                  <Icon icon={row.icon} aria-hidden='true' />
                  <span>{row.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {open && <MaintSheet row={open} isAdmin={viewer.isAdmin === true} onClose={() => setSelection(null)} />}
    </>
  );
}

import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import './DragStrip.css';

const TOUCH_SLOP_PX = 8;
const MOUSE_SLOP_PX = 4;

interface Gesture {
  id: number;
  x0: number;
  y0: number;
  lastX: number;
  width: number;
  slop: number;
  start: number;
  raw: number;
  engaged: boolean;
}

interface DragStripProps {
  value: number;
  onCommit: (next: number) => void;
  label: string;
  mini?: boolean;
  muted?: boolean;
  /** CSS background of the filled part. */
  fill?: string;
  /** Shown instead of `0%`. */
  zeroLabel?: string;
  /** Keep a touch that first drifts up or down, instead of leaving it to the page to scroll. */
  holdTouch?: boolean;
}

/** Relative-drag level strip. A tap does nothing; a horizontal drag moves the level by the finger's travel
 *  (one strip width = 100 points) and commits once on release. Vertical swipes are left to the page unless `holdTouch`.
 *  The range input exists only for keyboard and assistive tech. */
export function DragStrip({ value, onCommit, label, mini = false, muted = false, fill, zeroLabel, holdTouch = false }: DragStripProps) {
  const [drag, setDrag] = useState<number | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const shown = drag ?? Math.max(0, Math.min(100, Math.round(value)));

  const finish = (e: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    if (!g.engaged) return;
    setDrag(null);
    const next = Math.round(g.raw);
    if (commit && next !== g.start) onCommit(next);
  };

  return (
    <>
      <div
        className={`drag-strip${mini ? ' drag-strip--mini' : ''}${holdTouch ? ' drag-strip--hold' : ''}${drag != null ? ' is-dragging' : ''}${muted ? ' is-muted' : ''}`}
        data-interactive='true'
        onPointerDown={e => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          if (gesture.current?.engaged) return;
          gesture.current = {
            id: e.pointerId,
            x0: e.clientX,
            y0: e.clientY,
            lastX: e.clientX,
            width: Math.max(1, e.currentTarget.getBoundingClientRect().width),
            slop: e.pointerType === 'mouse' ? MOUSE_SLOP_PX : TOUCH_SLOP_PX,
            start: shown,
            raw: shown,
            engaged: false,
          };
        }}
        onPointerMove={e => {
          const g = gesture.current;
          if (!g || g.id !== e.pointerId) return;
          if (e.pointerType === 'mouse' && e.buttons === 0) {
            finish(e, false);
            return;
          }
          if (!g.engaged) {
            const dx = Math.abs(e.clientX - g.x0);
            const dy = Math.abs(e.clientY - g.y0);
            if (!holdTouch && dy > g.slop && dy >= dx) {
              gesture.current = null;
              return;
            }
            if (dx <= g.slop) return;
            g.engaged = true;
            g.lastX = e.clientX;
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag(g.start);
            return;
          }
          g.raw = Math.max(0, Math.min(100, g.raw + ((e.clientX - g.lastX) / g.width) * 100));
          g.lastX = e.clientX;
          setDrag(Math.round(g.raw));
        }}
        onPointerUp={e => finish(e, true)}
        onPointerCancel={e => finish(e, false)}
        onLostPointerCapture={e => finish(e, false)}
      >
        <div className='drag-strip-fill' style={{ width: `${shown}%`, background: muted ? undefined : fill }} />
        <input
          type='range'
          className='drag-strip-input'
          min={0}
          max={100}
          step={1}
          value={shown}
          onChange={e => onCommit(Number(e.currentTarget.value))}
          aria-label={label}
        />
      </div>
      <span className={`drag-strip-value${drag != null ? ' is-live' : ''}`}>{shown === 0 && zeroLabel ? zeroLabel : `${shown}%`}</span>
    </>
  );
}

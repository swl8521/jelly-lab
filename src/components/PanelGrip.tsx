import { memo, useRef } from "react";

/** How far a pointer has to travel before it counts as a pull. */
const PULL_DISTANCE = 20;

interface PanelGripProps {
  open: boolean;
  /** Id of the panel this handle moves. */
  controls: string;
  onChange: (open: boolean) => void;
}

/**
 * The handle that pulls a panel down and pushes it back up.
 *
 * A pull of some distance decides which way the panel goes, so the gesture
 * says what it means rather than just flipping whatever state it found.
 * Anything shorter is a tap and flips it. It is a button rather than a bare
 * handle so the keyboard and screen readers get it without extra work.
 */
export const PanelGrip = memo(function PanelGrip(
  { open, controls, onChange }: PanelGripProps,
) {
  const startY = useRef<number | null>(null);
  const pulled = useRef(false);

  return (
    <button
      type="button"
      className="panel-grip"
      aria-expanded={open}
      aria-controls={controls}
      onPointerDown={(event) => {
        startY.current = event.clientY;
        pulled.current = false;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (startY.current === null) return;
        const moved = event.clientY - startY.current;
        if (Math.abs(moved) < PULL_DISTANCE) return;

        // One decision per pull: let go and take hold again for the next.
        startY.current = null;
        pulled.current = true;
        // The panel sits at the bottom: pulling up brings it out, pushing
        // down puts it away.
        onChange(moved < 0);
      }}
      onPointerUp={() => { startY.current = null; }}
      onPointerCancel={() => { startY.current = null; }}
      onClick={() => {
        // The pull already said which way. A tap is what is left.
        if (pulled.current) { pulled.current = false; return; }
        onChange(!open);
      }}
    >
      <span className="panel-grip-bar" aria-hidden="true" />
      <span className="visually-hidden">
        {open ? "조작판 내리기" : "조작판 올리기"}
      </span>
    </button>
  );
});

import { memo } from "react";

/**
 * The cross on a panel's way out, drawn rather than typed.
 *
 * It was the character "×", which does not sit in the middle of a round
 * button: a font places it on the maths axis, above the middle of the line
 * box, and with letters either side of it that is right - alone in a circle
 * it reads as crooked. Two strokes across a square box have a middle, and
 * it is the middle of the box.
 */
export const CloseIcon = memo(function CloseIcon() {
  return (
    <svg className="close-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M7 7l10 10M17 7L7 17"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
});

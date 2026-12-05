import { useEffect, useRef } from "react";
import { ButtonClicks, listenForButtonPresses } from "../audio/ButtonClick";

/**
 * Gives every button of the page a tap when it is pressed.
 *
 * One listener for the whole document, set up once, rather than a handler
 * on each control: the buttons live in half a dozen components and more are
 * coming, and a rule nobody has to remember to follow is the only kind that
 * stays true. The look that goes with it is one rule in `App.css`.
 *
 * Off with the page's sound. Somebody who turned the room quiet wants the
 * page quiet, not the jelly quiet and the buttons still tapping.
 */
export function useButtonClicks(enabled: boolean): void {
  const clicks = useRef<ButtonClicks | null>(null);

  useEffect(() => {
    const own = new ButtonClicks();
    clicks.current = own;
    const stop = listenForButtonPresses(document, own);

    return () => {
      stop();
      clicks.current = null;
      own.dispose();
    };
  }, []);

  useEffect(() => {
    clicks.current?.setEnabled(enabled);
  }, [enabled]);
}

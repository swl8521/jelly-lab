/**
 * How long the pointer has to stay down before it is walking somewhere.
 *
 * Short enough not to feel like waiting, long enough that a flick of the
 * view is never read as a walk. A quick drag turns the camera, as it always
 * has; keeping your finger down walks that way.
 */
export const HOLD_MS = 320;

/**
 * How far the pointer may wander in that time and still be a hold, in client
 * pixels. Past it the gesture was somebody turning the view, and this one is
 * given up on entirely - it does not become a walk later in the same press.
 */
export const STILL_PIXELS = 14;

/**
 * Press and hold to walk that way.
 *
 * Only the gesture lives here, in plain numbers, so it can be tested without
 * a browser: what is under the finger, where the ground is and how the jelly
 * is pushed are all somebody else's business (`SceneManager`).
 *
 * One pointer at a time. A second finger while the first is down is a
 * two-finger gesture on the view, not a second walker, so it gives up on the
 * walk rather than taking it over.
 */
export class HoldWalk {
  private pointerId: number | null = null;
  private startedAt = 0;
  private fromX = 0;
  private fromY = 0;
  private atX = 0;
  private atY = 0;
  private given = false;

  down(pointerId: number, x: number, y: number, now: number): void {
    if (this.pointerId !== null) {
      // A second finger. Whatever this is, it is not one person walking.
      this.given = true;
      return;
    }

    this.pointerId = pointerId;
    this.startedAt = now;
    this.fromX = x;
    this.fromY = y;
    this.atX = x;
    this.atY = y;
    this.given = false;
  }

  move(pointerId: number, x: number, y: number, now: number): void {
    if (pointerId !== this.pointerId || this.given) return;

    this.atX = x;
    this.atY = y;

    // Moved before the hold was earned: that was a drag on the view. Once
    // the walk has started the finger may go wherever it likes - it is
    // steering.
    if (now - this.startedAt < HOLD_MS
      && Math.hypot(x - this.fromX, y - this.fromY) > STILL_PIXELS) {
      this.given = true;
    }
  }

  up(pointerId: number): void {
    if (pointerId !== this.pointerId) return;
    this.release();
  }

  /** Gives up on the press entirely: a grab took it, or the page lost focus. */
  release(): void {
    this.pointerId = null;
    this.given = false;
  }

  /** Where the finger is, once it has been held long enough. Null otherwise. */
  aimAt(now: number): { x: number; y: number } | null {
    if (this.pointerId === null || this.given) return null;
    if (now - this.startedAt < HOLD_MS) return null;

    return { x: this.atX, y: this.atY };
  }
}

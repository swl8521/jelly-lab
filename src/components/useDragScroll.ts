import { useEffect, useRef } from "react";

/**
 * Anything that handles its own press: a drag must not steal these. A canvas
 * is in the list because the Moon in the map panel is turned by dragging it.
 */
const HANDLES = "button, a, input, select, textarea, canvas";
/** Pixels before a press becomes a drag, so a plain click still works. */
const SLOP = 3;

export interface ScrollBox { scrollTop: number; scrollHeight: number; clientHeight: number }

/** Where a drag of `dy` pixels lands, kept inside the panel's own range. */
export function dragTo(box: ScrollBox, dy: number): number {
  return Math.min(Math.max(box.scrollTop - dy, 0), Math.max(0, box.scrollHeight - box.clientHeight));
}

/**
 * Hidden scrollbars leave a mouse with nothing to grab, so the panel drags itself.
 * The wheel keeps working on its own; touch keeps the browser's scrolling, which
 * already has momentum and rubber banding that a pointer handler would only spoil.
 */
export function useDragScroll<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let pointer: number | null = null;
    let lastY = 0;
    let dragging = false;
    const down = (event: PointerEvent) => {
      if (pointer !== null || event.pointerType !== "mouse" || event.button !== 0) return;
      if (!(event.target instanceof Element) || event.target.closest(HANDLES)) return;
      // A panel can hold a list that drags itself. The press belongs to the
      // innermost one, so an outer box lets it go rather than scrolling too.
      const inner = event.target.closest(".drag-scroll");
      if (inner && inner !== element) return;
      pointer = event.pointerId; lastY = event.clientY; dragging = false;
    };
    const move = (event: PointerEvent) => {
      if (pointer !== event.pointerId) return;
      const dy = event.clientY - lastY;
      if (!dragging) {
        if (Math.abs(dy) < SLOP) return;
        dragging = true; element.setPointerCapture(event.pointerId); element.style.cursor = "grabbing";
      }
      lastY = event.clientY;
      element.scrollTop = dragTo(element, dy);
      event.preventDefault();
    };
    const release = () => { pointer = null; dragging = false; element.style.cursor = ""; };
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", release);
    element.addEventListener("pointercancel", release);
    window.addEventListener("blur", release);
    return () => {
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", release);
      element.removeEventListener("pointercancel", release);
      window.removeEventListener("blur", release);
      element.style.cursor = "";
    };
  }, []);
  return ref;
}

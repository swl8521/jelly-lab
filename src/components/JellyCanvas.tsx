import { useEffect, useRef } from "react";
import { SceneManager } from "../engine/SceneManager";

export default function JellyCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;

    if (!container) return;

    const sceneManager = new SceneManager(container);

    sceneManager.render();

    const resizeObserver = new ResizeObserver(() => {
      sceneManager.resize(
        container.clientWidth,
        container.clientHeight
      );
    });

    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      sceneManager.dispose();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="jelly-canvas"
    />
  );
}
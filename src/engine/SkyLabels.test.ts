import { Body } from "astronomy-engine";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import type { RoundGround } from "./RoundGround";
import { SkyLabels } from "./SkyLabels";
import { miningTexts } from "../shared/miningTexts";

class ElementStub {
  readonly children: ElementStub[] = [];
  readonly style: Record<string, string> = {};
  hidden = false;
  textContent = "";
  append(...children: ElementStub[]) { this.children.push(...children); }
  setAttribute() {}
  readonly listeners = new Map<string, () => void>();
  readonly classList = { toggle: vi.fn() };
  addEventListener(name: string, handler: () => void) { this.listeners.set(name, handler); }
}

describe("sky labels", () => {
  it("opens Mars orbit from the Mars label without adding actions to other labels", () => {
    vi.stubGlobal("document", { createElement: () => new ElementStub() });
    try {
      const host = new ElementStub();
      const openMars = vi.fn();
      new SkyLabels(host as unknown as HTMLElement, [
        { body: Body.Mars, position: new Vector3(0, 0, -1100), radius: 0, visible: true },
        { body: Body.Jupiter, position: new Vector3(1, 0, -1100), radius: 0, visible: true },
      ], openMars);
      const [mars, jupiter] = host.children[0].children;
      mars.listeners.get("click")?.();
      expect(openMars).toHaveBeenCalledOnce();
      expect(jupiter.listeners.has("click")).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("names a visible target and hides it behind terrain or the camera", () => {
    vi.stubGlobal("document", { createElement: () => new ElementStub() });
    try {
      const host = new ElementStub();
      const target = { body: "Sun" as const, position: new Vector3(0, 0, -1100), radius: 6, visible: true };
      const labels = new SkyLabels(host as unknown as HTMLElement, [target]);
      labels.setNames(miningTexts("ko").skyNames);
      labels.resize(800, 600);
      const label = host.children[0].children[0];
      const camera = new PerspectiveCamera(48, 800 / 600, 0.3, 3600);
      camera.position.set(0, 0, 300);
      camera.updateMatrixWorld();
      const ground = { hitDistance: vi.fn(() => Infinity) } as unknown as RoundGround;

      labels.draw(camera, ground);
      expect(label.hidden).toBe(true);

      target.position.x = 1000;
      camera.lookAt(target.position);
      camera.updateMatrixWorld();
      labels.draw(camera, ground);
      expect(label.hidden).toBe(false);
      expect(label.textContent).toBe("태양");
      expect(label.style.transform).toBe("translate(408px, 300px) translate(0, -50%)");

      camera.lookAt(0, 0, 600);
      camera.updateMatrixWorld();
      labels.draw(camera, ground);
      expect(label.hidden).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

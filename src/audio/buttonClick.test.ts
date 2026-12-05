import { describe, expect, it, vi } from "vitest";
import { ButtonClicks, listenForButtonPresses, renderButtonClick } from "./ButtonClick";

describe("the sound a button makes", () => {
  it("is a tap, not a note", () => {
    const samples = renderButtonClick(48000);

    // Eleven milliseconds. Anything longer is heard as a sound with a
    // pitch, and a pitch next to a room playing the piano is in the key by
    // luck or out of it by luck.
    expect(samples.length).toBe(Math.ceil(0.011 * 48000));
    expect(samples.length / 48000).toBeLessThan(0.02);
  });

  it("starts and ends at silence, so the speaker is not clicked", () => {
    const samples = renderButtonClick(48000);

    expect(Math.abs(samples[0])).toBe(0);
    expect(Math.abs(samples[samples.length - 1])).toBeLessThan(0.001);

    // Held to the loudest the noise can be, not to whatever it happened to
    // be: the decay has the end taken off it, so the last sample is near
    // silence however the burst fell out.
    const loudest = renderButtonClick(48000, () => 1);
    expect(Math.abs(loudest[loudest.length - 1])).toBeLessThan(0.001);
  });

  it("is loudest near the start and gone by the end", () => {
    const samples = renderButtonClick(48000, () => 1);
    const loudest = (from: number, to: number) =>
      Math.max(...Array.from(samples.slice(from, to), Math.abs));
    const third = Math.floor(samples.length / 3);

    expect(loudest(0, third)).toBeGreaterThan(loudest(2 * third, samples.length));
  });

  it("refuses a sample rate no sound card has", () => {
    expect(() => renderButtonClick(0)).toThrow();
    expect(() => renderButtonClick(Number.NaN)).toThrow();
    expect(() => renderButtonClick(1_000_000)).toThrow();
  });
});

describe("playing it", () => {
  function fakeContext() {
    const started: unknown[] = [];
    const context = {
      sampleRate: 48000,
      currentTime: 0,
      state: "running",
      destination: {},
      createBuffer: (_channels: number, length: number) => ({
        getChannelData: () => new Float32Array(length),
      }),
      createBufferSource: () => ({
        buffer: null as unknown,
        connect: () => {},
        disconnect: () => {},
        start: () => started.push(1),
        onended: null,
      }),
      createGain: () => ({
        gain: { setValueAtTime: () => {} },
        connect: () => {},
        disconnect: () => {},
      }),
      close: () => Promise.resolve(),
    };

    return { context, started };
  }

  it("makes no sound at all while the page is quiet", () => {
    const { context, started } = fakeContext();
    const clicks = new ButtonClicks({ create: () => context as unknown as AudioContext });

    clicks.setEnabled(false);
    clicks.play();
    expect(started).toHaveLength(0);
    expect(clicks.enabled).toBe(false);

    clicks.setEnabled(true);
    clicks.play();
    expect(started).toHaveLength(1);
  });

  it("waits for the first press before asking for a sound card", () => {
    // A browser only starts an audio context inside a gesture, and a press
    // is one. Opening it at load would be refused and stay refused.
    const make = vi.fn(() => fakeContext().context as unknown as AudioContext);
    const clicks = new ButtonClicks({ create: make });

    expect(make).not.toHaveBeenCalled();
    clicks.play();
    clicks.play();
    // And only the once: the same context, and the same rendered click.
    expect(make).toHaveBeenCalledTimes(1);
  });

  it("carries on where there is no audio to be had", () => {
    const clicks = new ButtonClicks({ create: () => { throw new Error("none"); } });

    expect(() => clicks.play()).not.toThrow();
    expect(() => clicks.dispose()).not.toThrow();
  });
});

describe("hearing every button of a page", () => {
  /**
   * A page, as the listener sees one: a thing to listen on, and targets
   * that can be asked what button they are inside. No browser here, so the
   * stand-ins answer `closest` and `matches` and nothing else - which is
   * all the listener asks of them.
   */
  function page() {
    const listeners = new Map<string, EventListener[]>();
    const root = {
      addEventListener: (kind: string, listener: EventListener) => {
        listeners.set(kind, [...(listeners.get(kind) ?? []), listener]);
      },
      removeEventListener: (kind: string, listener: EventListener) => {
        listeners.set(kind, (listeners.get(kind) ?? []).filter((one) => one !== listener));
      },
    } as unknown as EventTarget;

    const button = (disabled: boolean) => ({
      matches: (selector: string) => selector === ":disabled" && disabled,
    });
    const inside = (held: { matches(selector: string): boolean } | null) => ({
      closest: () => held,
    });

    const press = (target: unknown) => {
      for (const listener of listeners.get("pointerdown") ?? []) {
        listener({ target } as unknown as Event);
      }
    };

    return { root, button, inside, press };
  }

  it("answers a press on a button, and on what is drawn inside one", () => {
    const { root, button, inside, press } = page();
    let played = 0;
    const stop = listenForButtonPresses(root, { play: () => { played++; } });

    press(inside(button(false)));
    expect(played).toBe(1);
    // An icon inside the button is what the pointer actually lands on, and
    // it finds its way up to the button the same way.
    press(inside(button(false)));
    expect(played).toBe(2);

    stop();
  });

  it("says nothing for a disabled button or for what is not one", () => {
    const { root, button, inside, press } = page();
    let played = 0;
    const stop = listenForButtonPresses(root, { play: () => { played++; } });

    press(inside(button(true)));
    press(inside(null));
    press({});
    press(null);
    expect(played).toBe(0);

    stop();
  });

  it("stops listening when it is told to", () => {
    const { root, button, inside, press } = page();
    let played = 0;
    const stop = listenForButtonPresses(root, { play: () => { played++; } });

    stop();
    press(inside(button(false)));
    expect(played).toBe(0);
  });
});

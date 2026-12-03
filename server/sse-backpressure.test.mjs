import { afterEach, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import { createSharedApi } from "./shared-api.mjs";

let api;
let server;
afterEach(async() => {
  api?.close();
  if (server) {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
  server = undefined;
  api = undefined;
  vi.useRealTimers();
});

function room(count = 5) {
  let step = 0, sequence = 0;
  const bodies = Array.from({length: count},(_, b) => ({id: `jelly-${b}`, owner: 1, color: null, scale: 1, fed: 0,
    positions: Array.from({length: 192},(_, i) => Math.sin(i+b)*2.123456789),
  }));
  return {
    advance: () => { step++; },
    ownerNumber: () => 1,
    endGrab: () => {},
    removeJellies: () => {},
    snapshot,
    // One room, one interest cell: this test is about a blocked socket, not
    // about who is sent what.
    cellKeyOf: () => "0:0",
    snapshotsByCell(cells) {
      const payload = snapshot();
      return new Map([...new Set(cells)].map(key => [key, payload]));
    },
  };

  function snapshot(you) {
    return {version: 4, epoch: 0, sequence: ++sequence, step, simulationTime: step/60, stepMs: 0,
      bodies, pieces:[], piecesToFull:19, scaleLimit:2, divisionAt:2,...(you ? {you}:{}),
    };
  }
}
function slowResponse() {
  const response = new EventEmitter();
  response.writeHead = vi.fn(() => response);
  response.write = vi.fn(() => false);
  response.destroy = vi.fn(() => response.emit("close"));
  response.end = vi.fn();
  return response;
}

it("waits for drain without destroying the client or accumulating stale snapshots",() => {
  vi.useFakeTimers({toFake: ["setInterval", "clearInterval", "performance"]});
  api = createSharedApi(room());
  const response = slowResponse();
  api.handle({url: "/api/shared/events", method: "GET", headers: {}}, response);
  vi.advanceTimersByTime(200);
  expect(response.write).toHaveBeenCalledTimes(1);
  expect(response.destroy).not.toHaveBeenCalled();
  response.emit("drain");
  vi.advanceTimersByTime(50);
  expect(response.write).toHaveBeenCalledTimes(2);
  const message = response.write.mock.calls[1][0];
  const snapshot = JSON.parse(message.split("\n").find(line => line.startsWith("data: ")).slice(6));
  expect(snapshot.step).toBe(5); // Skipped intermediate snapshots; no replay queue.
});

it("only drops a blocked connection after a drain timeout",() => {
  vi.useFakeTimers({toFake: ["setInterval", "clearInterval", "performance"]});
  api = createSharedApi(room());
  const response = slowResponse();
  api.handle({url: "/api/shared/events", method: "GET", headers: {}}, response);
  vi.advanceTimersByTime(9950);
  expect(response.destroy).not.toHaveBeenCalled();
  vi.advanceTimersByTime(150);
  expect(response.destroy).toHaveBeenCalledTimes(1);
  expect(response.write).toHaveBeenCalledTimes(1);
});

it.each([5,8])("keeps a real %i-jelly SSE connection alive when a snapshot exceeds the write buffer", async(count) => {
  const world = room(count);
  expect(Buffer.byteLength(JSON.stringify(world.snapshot()))).toBeGreaterThan(16384);
  api = createSharedApi(world);
  let pressure = 0;
  server = createServer({highWaterMark: 1024},(request, response) => {
    const write = response.write;
    response.write = function(...args) {
      const accepted = write.apply(this, args);
      if (!accepted) pressure++;
      return accepted;
    };
    if (!api.handle(request, response)) response.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(),4000);
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/shared/events`, {signal: controller.signal});
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "", frames = 0;
    while (frames<6) {
      const result = await reader.read();
      if (result.done) throw new Error("SSE ended while the client was reading");
      buffer += decoder.decode(result.value, {stream: true});
      const parts = buffer.split("\n\n");
      buffer = parts.pop();
      for (const part of parts) {
        const data = part.split("\n").find(line => line.startsWith("data: "));
        if (data) {
          expect(JSON.parse(data.slice(6)).bodies).toHaveLength(count);
          frames++;
        }
      }
    }
    expect(pressure).toBeGreaterThan(0);
    expect(frames).toBeGreaterThanOrEqual(6);
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
},10000);

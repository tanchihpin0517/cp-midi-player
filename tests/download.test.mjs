import assert from "node:assert/strict";
import test from "node:test";
import { downloadBuffer } from "../src/download.ts";

test("downloads report byte progress and preserve the complete bank", async (t) => {
  const updates = [];
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2]));
      controller.enqueue(new Uint8Array([3, 4, 5]));
      controller.close();
    }
  }), { headers: { "content-length": "5" } }));
  const bank = await downloadBuffer("bank.sf3", (...update) => updates.push(update));
  assert.deepEqual([...new Uint8Array(bank)], [1, 2, 3, 4, 5]);
  assert.deepEqual(updates, [[0, 5], [2, 5], [5, 5]]);
});

test("slow but progressing downloads do not time out; stalled bodies do", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let stream;
  t.mock.method(globalThis, "fetch", async (_url, { signal }) => new Response(new ReadableStream({
    start(controller) {
      stream = controller;
      signal.addEventListener("abort", () => controller.error(new Error("aborted")));
    }
  })));
  const pending = downloadBuffer("bank.sf3");
  const rejection = assert.rejects(pending, /Download stalled for 30 seconds/);
  await Promise.resolve();
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(20_000);
    stream.enqueue(new Uint8Array([i]));
    await Promise.resolve();
    await Promise.resolve();
  }
  t.mock.timers.tick(30_000);
  await rejection;
});

test("HTTP failures surface and a subsequent download can succeed", async (t) => {
  let attempts = 0;
  t.mock.method(globalThis, "fetch", async () => ++attempts === 1
    ? new Response(null, { status: 404 })
    : new Response(new Uint8Array([7])));
  await assert.rejects(downloadBuffer("bank.sf3"), /HTTP 404/);
  assert.deepEqual([...new Uint8Array(await downloadBuffer("bank.sf3"))], [7]);
});

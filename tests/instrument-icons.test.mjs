import assert from "node:assert/strict";
import test from "node:test";
import { getInstrumentIconSvg, instrumentIconCount } from "../src/instrument-icons.ts";
import { getInstrumentThumbnailIndex } from "../src/instrument-thumbnails.ts";

test("every General MIDI family cell has its own icon", () => {
  assert.equal(instrumentIconCount, 16);
  const icons = Array.from({ length: instrumentIconCount }, (_, index) => getInstrumentIconSvg(index));
  for (const icon of icons) {
    assert.match(icon, /^<svg class="track-icon" viewBox="0 0 24 24" aria-hidden="true"/);
  }
  assert.equal(new Set(icons).size, instrumentIconCount);
});

test("drum kits and unknown families get an icon", () => {
  assert.equal(
    getInstrumentIconSvg(getInstrumentThumbnailIndex("piano", true)),
    getInstrumentIconSvg(14)
  );
  assert.equal(getInstrumentIconSvg(99), getInstrumentIconSvg(12));
});

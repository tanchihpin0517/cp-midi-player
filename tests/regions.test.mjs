import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_REGION_COLOR,
  mergeSpans,
  parseNotesMark,
  parseRegionTime,
  parseRegionTracks,
  parseRulerMark,
  regionCoversLane,
  resolveRegions,
  setRegionColor,
  spansOutside
} from "../src/regions.ts";

test("regions get their defaults and are cut to the piece", () => {
  assert.deepEqual(
    resolveRegions(
      [
        { start: 5.83, end: 11.83 },
        { start: -2, end: 3, ruler: "band", notes: "lines", color: "teal", tracks: [1, 3.9] },
        { start: 18, end: 99, notes: "fade" }
      ],
      20
    ),
    [
      { start: 5.83, end: 11.83, ruler: "tint", notes: "fill", color: DEFAULT_REGION_COLOR, tracks: undefined },
      { start: 0, end: 3, ruler: "band", notes: "lines", color: "teal", tracks: [1, 3] },
      { start: 18, end: 20, ruler: "tint", notes: "fade", color: DEFAULT_REGION_COLOR, tracks: undefined }
    ]
  );
});

test("the marks on the ruler and on the notes do not change each other", () => {
  const marks = (source) => {
    const [region] = resolveRegions([{ start: 1, end: 2, ...source }], 20);
    return [region.ruler, region.notes];
  };
  assert.deepEqual(marks({}), ["tint", "fill"]);
  for (const ruler of ["tint", "band", "none"]) {
    assert.deepEqual(marks({ ruler }), [ruler, "fill"]);
  }
  for (const notes of ["fill", "lines", "fade", "none"]) {
    assert.deepEqual(marks({ notes }), ["tint", notes]);
  }
  assert.deepEqual(marks({ ruler: "none", notes: "none" }), ["none", "none"]);
});

test("regions without a usable stretch of time are ignored", () => {
  assert.deepEqual(
    resolveRegions(
      [
        { start: NaN, end: 4 },
        { start: 1, end: Infinity },
        { start: 4, end: 4 },
        { start: 6, end: 5 },
        { start: 20, end: 25 },
        { start: -5, end: 0 }
      ],
      20
    ),
    []
  );
});

test("region attributes: times, marks and tracks", () => {
  assert.equal(parseRegionTime("5.83"), 5.83);
  assert.equal(parseRegionTime("0"), 0);
  for (const value of [null, "", " ", "5s"]) {
    assert.ok(Number.isNaN(parseRegionTime(value)), `${value} is not a time`);
  }
  for (const mark of ["tint", "band", "none"]) assert.equal(parseRulerMark(mark), mark);
  for (const mark of ["fill", "lines", "fade", "none"]) assert.equal(parseNotesMark(mark), mark);
  // Including a mark that belongs to the other side.
  for (const value of [null, undefined, "", "stripes", "fade"]) {
    assert.equal(parseRulerMark(value), "tint");
  }
  for (const value of [null, undefined, "", "stripes", "band"]) {
    assert.equal(parseNotesMark(value), "fill");
  }
  assert.equal(parseRegionTracks(null), undefined);
  assert.equal(parseRegionTracks(" "), undefined);
  assert.deepEqual(parseRegionTracks("1, 3,,x"), [1, 3]);
  assert.deepEqual(parseRegionTracks("x"), [], "a list naming no track is not every track");
});

test("tracks counts MIDI tracks from 1; without it recordings are marked too", () => {
  const first = { kind: "midi", index: 0 };
  const second = { kind: "midi", index: 1 };
  const recording = { kind: "audio", index: 0 };
  assert.deepEqual([first, second, recording].map((lane) => regionCoversLane({}, lane)), [true, true, true]);
  assert.deepEqual(
    [first, second, recording].map((lane) => regionCoversLane({ tracks: [1] }, lane)),
    [true, false, false]
  );
});

test("overlapping, touching and nested spans join; the input is left alone", () => {
  const spans = [
    { start: 8, end: 9 },
    { start: 1, end: 6 },
    { start: 2, end: 3 },
    { start: 6, end: 7 }
  ];
  const before = structuredClone(spans);
  assert.deepEqual(mergeSpans(spans), [{ start: 1, end: 7 }, { start: 8, end: 9 }]);
  assert.deepEqual(spans, before);
});

test("what lies outside several spans is counted once", () => {
  const spans = [{ start: 12, end: 14 }, { start: 2, end: 5 }, { start: 4, end: 6 }];
  assert.deepEqual(spansOutside(spans, 0, 20), [
    { start: 0, end: 2 },
    { start: 6, end: 12 },
    { start: 14, end: 20 }
  ]);
  assert.deepEqual(spansOutside(spans, 3, 13), [{ start: 6, end: 12 }], "zoomed in");
  assert.deepEqual(spansOutside(spans, 7, 9), [{ start: 7, end: 9 }], "between spans");
  assert.deepEqual(spansOutside(spans, 2.5, 5.5), [], "inside a span");
  assert.deepEqual(spansOutside(spans, 16, 20), [{ start: 16, end: 20 }], "past every span");
});

test("a color the canvas cannot read falls back to orange, not the region before it", () => {
  // Like a canvas, ignore what is not a color.
  const known = new Set([DEFAULT_REGION_COLOR, "teal"]);
  const styles = { fillStyle: "#000000", strokeStyle: "#000000" };
  const context = new Proxy(styles, {
    set: (target, key, value) => {
      if (known.has(value)) target[key] = value;
      return true;
    }
  });
  setRegionColor(context, "teal");
  assert.deepEqual(styles, { fillStyle: "teal", strokeStyle: "teal" });
  setRegionColor(context, "no-such-color");
  assert.deepEqual(styles, { fillStyle: DEFAULT_REGION_COLOR, strokeStyle: DEFAULT_REGION_COLOR });
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  clampBarHeight,
  HEADING_HEIGHT_RANGE,
  TRANSPORT_HEIGHT_RANGE
} from "../src/bar-heights.ts";

test("bar heights round into their ranges and keep the default when unset", () => {
  assert.equal(clampBarHeight(30.4, HEADING_HEIGHT_RANGE), 30);
  assert.equal(clampBarHeight(10, HEADING_HEIGHT_RANGE), 24);
  assert.equal(clampBarHeight(200, HEADING_HEIGHT_RANGE), 64);
  assert.equal(clampBarHeight(10, TRANSPORT_HEIGHT_RANGE), 32);
  assert.equal(clampBarHeight(200, TRANSPORT_HEIGHT_RANGE), 96);
  assert.equal(clampBarHeight(undefined, TRANSPORT_HEIGHT_RANGE), undefined);
  assert.equal(clampBarHeight(Number.NaN, TRANSPORT_HEIGHT_RANGE), undefined);
});

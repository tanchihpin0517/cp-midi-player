import assert from "node:assert/strict";
import test from "node:test";
import { BackgroundLoader, getImageSize, getVisibleImageColumns } from "../src/background.ts";

/** A loader whose images arrive when the test says so. */
function setup() {
  const shown = [];
  const loads = [];
  const loader = new BackgroundLoader(
    (background) => shown.push(background),
    (url) => new Promise((resolve, reject) => loads.push({ url, resolve, reject })),
    (value) => ["teal", "#fdf6e3"].includes(value)
  );
  return { loader, shown, loads };
}
const settled = () => new Promise((resolve) => setImmediate(resolve));

test("a string is a color when it is one, and an image URL otherwise", async () => {
  const { loader, shown, loads } = setup();
  loader.set("#fdf6e3");
  assert.deepEqual(shown, [{ color: "#fdf6e3" }]);
  assert.equal(loads.length, 0);

  loader.set("img/bg.png");
  assert.equal(loads[0].url, "img/bg.png");
  assert.equal(shown.at(-1), undefined, "plain while loading");
  loads[0].resolve("image");
  await settled();
  assert.deepEqual(shown.at(-1), { image: "image" });
  assert.equal(loads.length, 1);
});

test("no background: missing, null or blank", () => {
  const { loader, shown, loads } = setup();
  for (const value of [undefined, null, "", "  "]) loader.set(value);
  assert.deepEqual(shown, [undefined, undefined, undefined, undefined]);
  assert.equal(loads.length, 0);
});

test("a canvas is ready at once; an unfinished image is waited for", async () => {
  const { loader, shown } = setup();
  const canvas = { width: 10, height: 10 };
  loader.set(canvas);
  assert.deepEqual(shown, [{ image: canvas }]);
  const image = { complete: false, decode: async () => {} };
  loader.set(image);
  assert.equal(shown.at(-1), undefined);
  await settled();
  assert.equal(shown.at(-1).image, image);
});

test("an image that fails to load leaves the plain look", async () => {
  const { loader, shown, loads } = setup();
  loader.set("missing.png");
  loads[0].reject(new Error("404"));
  await settled();
  assert.deepEqual(shown, [undefined]);
});

test("an earlier image that arrives late never replaces a newer background", async () => {
  const { loader, shown, loads } = setup();
  loader.set("slow.png");
  loader.set("fast.png");
  loads[1].resolve("fast");
  await settled();
  loads[0].resolve("slow");
  await settled();
  assert.deepEqual(shown.at(-1), { image: "fast" });

  loader.set("late.png");
  loader.set("teal");
  loads[2].resolve("late");
  await settled();
  assert.deepEqual(shown.at(-1), { color: "teal" });

  loader.set("removed.png");
  loader.set(null);
  loads[3].resolve("removed");
  await settled();
  assert.equal(shown.at(-1), undefined);
});

test("nothing arrives after dispose", async () => {
  const { loader, shown, loads } = setup();
  loader.set("bg.png");
  const count = shown.length;
  loader.dispose();
  loads[0].resolve("image");
  await settled();
  assert.equal(shown.length, count);
});

test("the image spans the whole piece, and zooming shows the columns in view", () => {
  assert.deepEqual(getVisibleImageColumns(0, 20, 20, 1000), { x: 0, width: 1000 });
  assert.deepEqual(getVisibleImageColumns(5, 10, 20, 1000), { x: 250, width: 250 });
});

test("image sizes come from the image itself, not from how a page shows it", () => {
  assert.deepEqual(
    getImageSize({ naturalWidth: 800, naturalHeight: 200, width: 80, height: 20 }),
    { width: 800, height: 200 }
  );
  assert.deepEqual(getImageSize({ width: 300, height: 150 }), { width: 300, height: 150 });
  assert.deepEqual(
    getImageSize({ width: { baseVal: { value: 30 } }, height: { baseVal: { value: 15 } } }),
    { width: 30, height: 15 }
  );
});

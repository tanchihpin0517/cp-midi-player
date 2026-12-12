import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const bundle = await build({
  entryPoints: ["src/cp-midi-player.ts"], bundle: true, write: false,
  format: "esm", platform: "node", loader: { ".css": "text" },
  plugins: [{ name: "capture-player-config", setup(b) {
    b.onResolve({ filter: /^\.\/player$/ }, () => ({ path: "player", namespace: "fake" }));
    b.onLoad({ filter: /.*/, namespace: "fake" }, () => ({ contents: `
      export function createCpMidiPlayer(config) {
        globalThis.testConfigs.push(config);
        return { ready: Promise.resolve(), trackCount: 1, destroy() {}, redraw() {} };
      }
    ` }));
  } }]
});

test("mount and custom elements preload by default, with explicit opt-outs", async (t) => {
  class Element {
    attributes = new Map(); style = { setProperty() {} }; isConnected = true;
    getAttribute(key) { return this.attributes.get(key) ?? null; }
    hasAttribute(key) { return this.attributes.has(key); }
    setAttribute(key, value) { this.attributes.set(key, value); }
    querySelector() { return new Element(); }
    querySelectorAll() { return []; }
    attachShadow() { return this.shadowRoot = new Element(); }
    addEventListener() {}
  }
  const configs = [];
  const globals = {
    testConfigs: configs, HTMLElement: Element,
    document: { baseURI: "https://example.org/", readyState: "complete",
      head: { append() {} }, createElement: () => new Element(), documentElement: new Element() },
    MutationObserver: class { observe() {} disconnect() {} },
    matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ fontSize: "16px" })
  };
  const descriptors = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  const mounted = [];
  t.after(() => {
    for (const player of mounted) player.destroy();
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const { mount, CpMidiPlayerElement } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
  for (const [options, expected] of [[{}, true], [{ preloadSoundFont: false }, false], [{ preloadSoundFont: true }, true]]) {
    mounted.push(mount(new Element(), { src: "song.mid", ...options }));
    assert.equal(configs.at(-1).preloadSoundFont, expected);
  }
  for (const [attributes, expected] of [[[], true], [["preload"], true], [["no-preload"], false], [["preload", "no-preload"], false]]) {
    const element = new CpMidiPlayerElement();
    element.setAttribute("src", "song.mid");
    for (const name of attributes) element.setAttribute(name, "");
    element.connectedCallback();
    mounted.push(element.player);
    assert.equal(configs.at(-1).preloadSoundFont, expected);
  }
  assert.ok(CpMidiPlayerElement.observedAttributes.includes("no-preload"));
  await Promise.resolve();
});

test("track rail, piano keyboard and track height settings reach the player", async (t) => {
  class Element {
    attributes = new Map(); style = { setProperty() {} }; isConnected = true;
    getAttribute(key) { return this.attributes.get(key) ?? null; }
    hasAttribute(key) { return this.attributes.has(key); }
    setAttribute(key, value) { this.attributes.set(key, value); }
    querySelector() { return new Element(); }
    querySelectorAll() { return []; }
    attachShadow() { return this.shadowRoot = new Element(); }
    addEventListener() {}
  }
  const configs = [];
  const globals = {
    testConfigs: configs, HTMLElement: Element,
    document: { baseURI: "https://example.org/", readyState: "complete",
      head: { append() {} }, createElement: () => new Element(), documentElement: new Element() },
    MutationObserver: class { observe() {} disconnect() {} },
    matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ fontSize: "16px" })
  };
  const descriptors = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  const mounted = [];
  t.after(() => {
    for (const player of mounted) player.destroy();
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const { mount, CpMidiPlayerElement } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
  for (const mode of [undefined, "open", "collapsed", "hidden"]) {
    mounted.push(mount(new Element(), { src: "song.mid", trackRail: mode }));
    assert.equal(configs.at(-1).trackRail, mode);
  }
  for (const [value, expected] of [["collapsed", "collapsed"], ["hidden", "hidden"], ["open", "open"], ["sideways", undefined]]) {
    const element = new CpMidiPlayerElement();
    element.setAttribute("src", "song.mid");
    element.setAttribute("track-rail", value);
    element.connectedCallback();
    mounted.push(element.player);
    assert.equal(configs.at(-1).trackRail, expected);
  }
  assert.ok(CpMidiPlayerElement.observedAttributes.includes("track-rail"));

  // The piano keyboard is opt-in.
  for (const [options, expected] of [[{}, false], [{ pianoKeys: true }, true], [{ pianoKeys: false }, false]]) {
    mounted.push(mount(new Element(), { src: "song.mid", ...options }));
    assert.equal(configs.at(-1).pianoKeys, expected);
  }
  for (const [attributes, expected] of [[[], false], [["piano-keys"], true]]) {
    const element = new CpMidiPlayerElement();
    element.setAttribute("src", "song.mid");
    for (const name of attributes) element.setAttribute(name, "");
    element.connectedCallback();
    mounted.push(element.player);
    assert.equal(configs.at(-1).pianoKeys, expected);
  }
  assert.ok(CpMidiPlayerElement.observedAttributes.includes("piano-keys"));

  // A starting track height passes through; values that are not numbers do not.
  mounted.push(mount(new Element(), { src: "song.mid", trackHeight: 120 }));
  assert.equal(configs.at(-1).trackHeight, 120);
  for (const [value, expected] of [["120", 120], ["64.5", 64.5], ["tall", undefined], ["", undefined]]) {
    const element = new CpMidiPlayerElement();
    element.setAttribute("src", "song.mid");
    element.setAttribute("track-height", value);
    element.connectedCallback();
    mounted.push(element.player);
    assert.equal(configs.at(-1).trackHeight, expected);
  }
  assert.ok(CpMidiPlayerElement.observedAttributes.includes("track-height"));

  // Bar heights pass through from mount() and from the attributes.
  mounted.push(mount(new Element(), { src: "song.mid", headingHeight: 28, transportHeight: 40 }));
  assert.equal(configs.at(-1).headingHeight, 28);
  assert.equal(configs.at(-1).transportHeight, 40);
  for (const [value, expected] of [["30", 30], ["short", undefined], ["", undefined]]) {
    const element = new CpMidiPlayerElement();
    element.setAttribute("src", "song.mid");
    element.setAttribute("heading-height", value);
    element.setAttribute("transport-height", value);
    element.connectedCallback();
    mounted.push(element.player);
    assert.equal(configs.at(-1).headingHeight, expected);
    assert.equal(configs.at(-1).transportHeight, expected);
  }
  assert.ok(CpMidiPlayerElement.observedAttributes.includes("heading-height"));
  assert.ok(CpMidiPlayerElement.observedAttributes.includes("transport-height"));

  // The settings gear shows unless the page turns it off.
  for (const [options, expected] of [[{}, true], [{ settingsPanel: false }, false]]) {
    mounted.push(mount(new Element(), { src: "song.mid", ...options }));
    assert.equal(configs.at(-1).settingsPanel, expected);
  }
  for (const [attributes, expected] of [[[], true], [["no-settings"], false]]) {
    const element = new CpMidiPlayerElement();
    element.setAttribute("src", "song.mid");
    for (const name of attributes) element.setAttribute(name, "");
    element.connectedCallback();
    mounted.push(element.player);
    assert.equal(configs.at(-1).settingsPanel, expected);
  }
  assert.ok(CpMidiPlayerElement.observedAttributes.includes("no-settings"));
  await Promise.resolve();
});

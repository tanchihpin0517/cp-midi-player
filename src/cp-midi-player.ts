import playerStyles from "./player.css";
import type { BackgroundSource } from "./background";
import { downloadBuffer, type DownloadProgress } from "./download";
import {
  clampBarHeight,
  DEFAULT_HEADING_HEIGHT,
  DEFAULT_TRANSPORT_HEIGHT,
  HEADING_HEIGHT_RANGE,
  TRANSPORT_HEIGHT_RANGE
} from "./bar-heights";
import {
  createCpMidiPlayer,
  type AudioExportWriter,
  type AudioTrackSource,
  type CpMidiPlayer,
  type SoundFontSource,
  type TrackRailMode
} from "./player";
import {
  parseNotesMark,
  parseRegionTime,
  parseRegionTracks,
  parseRulerMark,
  type RegionSource
} from "./regions";

export type { AudioTrackSource, CpMidiPlayer, SoundFontSource, TrackRailMode } from "./player";
export type { BackgroundSource } from "./background";
export type { RegionNotesMark, RegionRulerMark, RegionSource } from "./regions";

export type MountOptions = {
  /** MIDI file URL or bytes. */
  src: string | ArrayBuffer;
  /** Shown in messages and used for the WAV export name. */
  fileName?: string;
  /**
   * SF2/SF3/DLS as a URL or as bytes. Defaults to the bundled GeneralUser GS (SF3)
   * next to the script. Pass bytes where the host cannot serve SoundFont files.
   */
  soundFont?: string | ArrayBuffer;
  soundFontLabel?: string;
  /** Folder holding the worklet, SoundFont and font. Defaults to the script's folder. */
  assetBase?: string;
  /** "auto" follows prefers-color-scheme. */
  theme?: "auto" | "dark" | "light";
  /** Pause other players on the page when this one starts. Default true. */
  exclusive?: boolean;
  /** Fetch the SoundFont at mount instead of on first play. Default true. */
  preloadSoundFont?: boolean;
  /** localStorage key for remembering mute/solo/volume/view state. Off by default. */
  persistKey?: string;
  /** Show the Export WAV button (downloads a file). Default true. */
  wavExport?: boolean;
  /** Show the SoundFont menu so visitors can load their own bank. Default false. */
  soundFontMenu?: boolean;
  /** Initial view: "arrangement" (tracks, the default) or "piano-roll". */
  viewMode?: "piano-roll" | "arrangement";
  /**
   * The track list beside the notes: "open" (the default) or "collapsed" to its
   * instrument icons, which visitors can toggle; "hidden" leaves it out entirely,
   * along with the Tracks/Roll switch.
   */
  trackRail?: TrackRailMode;
  /** Draw a piano keyboard beside the Roll view's pitch rows. Default false. */
  pianoKeys?: boolean;
  /**
   * Starting height of each track in the Tracks view, 52–180 px. Without it tracks
   * fit the player's height (up to 88 px). Visitors can still change it.
   */
  trackHeight?: number;
  /**
   * Height of the top bar (the track list's heading and the ruler), 24–64 px.
   * Without it 36 px. Its controls shrink to fit.
   */
  headingHeight?: number;
  /**
   * Height of the transport at the bottom, 32–96 px; without it 48 px. Its
   * controls shrink to fit, and it stays one line at every width.
   */
  transportHeight?: number;
  /**
   * Show the gear button that opens display settings, where visitors change the
   * bar, track and row heights and can reset them to this page's values.
   * Default true.
   */
  settingsPanel?: boolean;
  /** Recordings (mix, stems) that play in step with the MIDI as extra mixer rows. */
  audioTracks?: readonly AudioTrackSource[];
  /**
   * Stretches of time to mark on the notes and the ruler. Change them later with
   * setRegions() on the player, which carries on playing.
   */
  regions?: readonly RegionSource[];
  /**
   * Drawn behind the notes: a CSS color, or an image as a URL or as something already
   * drawn, such as a canvas. An image is stretched from the start to the end of the
   * piece and over every track or pitch row. Change it later with setBackground().
   */
  background?: BackgroundSource;
};

const webStyles = `
:host {
  display: block;
  width: auto;
  /* Fits the track list unless the page sets a height; see fitHeightToTracks. */
  height: var(--cp-midi-player-fit-height, 32rem);
  --light-surface-base: #ffffff;
  --light-surface-raised: #f6f7f9;
  --light-surface-control: #eceef1;
  --light-surface-hover: #e3e6eb;
  --light-segment-on: #ffffff;
  --light-border: #e1e4e9;
  --light-border-strong: #d3d8df;
  --light-text: #1a1d23;
  --light-text-muted: #5d6470;
  --light-accent: #4f63d9;
  --light-accent-text: #ffffff;
  --light-accent-soft: rgba(79, 99, 217, 0.12);
  --light-range-track: #d5dae1;
  --light-range-thumb: #ffffff;
  --light-piano-key-light: #ffffff;
  --light-piano-key-dark: #353a44;
  --light-mute-on: #f0b43c;
  --light-mute-on-text: #3a2a05;
  --light-boost: #9a6700;
  --light-track-ink: #000000;
}
:host([hidden]) { display: none; }
:host([theme="light"]) {
  color-scheme: light;
  --surface-base: var(--light-surface-base);
  --surface-raised: var(--light-surface-raised);
  --surface-control: var(--light-surface-control);
  --surface-hover: var(--light-surface-hover);
  --segment-on: var(--light-segment-on);
  --border: var(--light-border);
  --border-strong: var(--light-border-strong);
  --text: var(--light-text);
  --text-muted: var(--light-text-muted);
  --accent: var(--light-accent);
  --accent-text: var(--light-accent-text);
  --accent-soft: var(--light-accent-soft);
  --range-track: var(--light-range-track);
  --range-thumb: var(--light-range-thumb);
  --piano-key-light: var(--light-piano-key-light);
  --piano-key-dark: var(--light-piano-key-dark);
  --mute-on: var(--light-mute-on);
  --mute-on-text: var(--light-mute-on-text);
  --boost: var(--light-boost);
  --warning: var(--light-boost);
  --track-ink: var(--light-track-ink);
}
:host([theme="dark"]) { color-scheme: dark; }
@media (prefers-color-scheme: light) {
  :host(:not([theme="dark"])) {
    color-scheme: light;
    --surface-base: var(--light-surface-base);
    --surface-raised: var(--light-surface-raised);
    --surface-control: var(--light-surface-control);
    --surface-hover: var(--light-surface-hover);
    --segment-on: var(--light-segment-on);
    --border: var(--light-border);
    --border-strong: var(--light-border-strong);
    --text: var(--light-text);
    --text-muted: var(--light-text-muted);
    --accent: var(--light-accent);
    --accent-text: var(--light-accent-text);
    --accent-soft: var(--light-accent-soft);
    --range-track: var(--light-range-track);
    --range-thumb: var(--light-range-thumb);
    --piano-key-light: var(--light-piano-key-light);
    --piano-key-dark: var(--light-piano-key-dark);
    --mute-on: var(--light-mute-on);
    --mute-on-text: var(--light-mute-on-text);
    --boost: var(--light-boost);
    --warning: var(--light-boost);
    --track-ink: var(--light-track-ink);
  }
}
`;

const AUDIO_TAG = "cp-midi-player-audio";
const AUDIO_ATTRIBUTES = ["src", "label", "offset", "before-midi-track"];
const REGION_TAG = "cp-midi-player-region";
const REGION_ATTRIBUTES = ["start", "end", "ruler", "notes", "color", "tracks"];

let defaultAssetBase = "";
const players = new Set<CpMidiPlayer>();
const soundBanks = new Map<string, Promise<ArrayBuffer>>();
const soundBankUsers = new Map<string, number>();
const soundBankProgress = new Map<string, {
  listeners: Set<DownloadProgress>;
  received: number;
  total?: number;
}>();

function retainSoundBank(url: string): void {
  soundBankUsers.set(url, (soundBankUsers.get(url) ?? 0) + 1);
}

function releaseSoundBank(url: string): void {
  const users = (soundBankUsers.get(url) ?? 1) - 1;
  if (users > 0) {
    soundBankUsers.set(url, users);
  } else {
    soundBankUsers.delete(url);
    soundBanks.delete(url);
  }
}

export function setDefaultAssetBase(base: string): void {
  defaultAssetBase = base;
}

/** Render a player into target's shadow root. Call destroy() on the result to remove it. */
export function mount(target: HTMLElement, options: MountOptions): CpMidiPlayer {
  const assetBase = ensureTrailingSlash(options.assetBase ?? defaultAssetBase);
  const asset = (name: string) => new URL(name, assetBase || document.baseURI).href;
  const defaultSoundFont: SoundFontSource = {
    url:
      options.soundFont instanceof ArrayBuffer
        ? registerSoundBank(options.soundFont)
        : (options.soundFont ?? asset("GeneralUser-GS.sf3")),
    label:
      options.soundFontLabel ??
      (typeof options.soundFont === "string"
        ? fileNameOf(options.soundFont)
        : options.soundFont
          ? "SoundFont"
          : "GeneralUser GS"),
    custom: false
  };
  retainSoundBank(defaultSoundFont.url);
  const fileName =
    options.fileName ??
    (typeof options.src === "string" ? fileNameOf(options.src) : "sequence.mid");

  ensureFontFace(asset("JetBrainsMono-Variable.ttf"));
  if (options.theme && options.theme !== "auto") {
    target.setAttribute("theme", options.theme);
  }
  const shadow = target.shadowRoot ?? target.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>${playerStyles}${webStyles}</style>
    <div id="app" aria-busy="true">
      <section class="loading-screen" role="status">
        <div class="loading-mark" aria-hidden="true"></div>
        <div>
          <strong>Reading MIDI structure</strong>
          <span>This should only take a moment.</span>
        </div>
      </section>
    </div>
    <input id="soundfont-file" type="file" accept=".sf2,.sf3,.dls" hidden>
  `;
  const app = shadow.querySelector<HTMLDivElement>("#app")!;
  const fileInput = shadow.querySelector<HTMLInputElement>("#soundfont-file")!;
  let customSoundFontUrl: string | undefined;

  const player: CpMidiPlayer = createCpMidiPlayer({
    app,
    keyboardTarget: target,
    pointerTarget: document,
    midi: options.src,
    fileName,
    workletUrl: asset("spessasynth_processor.min.js"),
    soundFont: defaultSoundFont,
    preloadSoundFont: options.preloadSoundFont ?? true,
    viewerState: options.viewMode ? { viewMode: options.viewMode } : undefined,
    defaultViewMode: "arrangement",
    trackRail: options.trackRail,
    pianoKeys: options.pianoKeys === true,
    trackHeight: options.trackHeight,
    headingHeight: options.headingHeight,
    transportHeight: options.transportHeight,
    settingsPanel: options.settingsPanel !== false,
    audioTracks: options.audioTracks?.map((track) => ({
      ...track,
      url: new URL(track.url, document.baseURI).href
    })),
    regions: options.regions,
    background: options.background,
    host: {
      loadState: () => readStorage(options.persistKey),
      saveState: (state) => writeStorage(options.persistKey, state),
      requestSoundFont:
        options.soundFontMenu !== true
          ? undefined
          : (kind) => {
              if (kind === "default") {
                player.setSoundFont(defaultSoundFont);
              } else {
                fileInput.click();
              }
            },
      beginAudioExport:
        options.wavExport === false ? undefined : beginDownload,
      fetchSoundBank,
      onPlaybackChange: (playing) => {
        if (playing && options.exclusive !== false) {
          for (const other of players) {
            if (other !== player && other.playing) {
              other.pause();
            }
          }
        }
        target.dispatchEvent(
          new CustomEvent(playing ? "play" : "pause", { bubbles: true, composed: true })
        );
      }
    }
  });

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) {
      return;
    }
    if (customSoundFontUrl) {
      releaseSoundBank(customSoundFontUrl);
      URL.revokeObjectURL(customSoundFontUrl);
    }
    customSoundFontUrl = URL.createObjectURL(file);
    retainSoundBank(customSoundFontUrl);
    player.setSoundFont({ url: customSoundFontUrl, label: file.name, custom: true });
  });

  // Fit to the height in use: the visitor's saved choice, else the page's track-height.
  void player.ready.then(() =>
    fitHeightToTracks(target, player.trackCount, player.trackHeight, {
      heading:
        clampBarHeight(options.headingHeight, HEADING_HEIGHT_RANGE) ?? DEFAULT_HEADING_HEIGHT,
      transport: clampBarHeight(options.transportHeight, TRANSPORT_HEIGHT_RANGE) ??
        DEFAULT_TRANSPORT_HEIGHT
    })
  );
  players.add(player);
  // The canvas is painted from CSS colors, so repaint it whenever the theme can change:
  // the host's `theme` attribute or the visitor's system setting.
  const themeObserver = new MutationObserver(() => player.redraw());
  themeObserver.observe(target, { attributes: true, attributeFilter: ["theme"] });
  const systemTheme = matchMedia("(prefers-color-scheme: dark)");
  const onSystemThemeChange = () => player.redraw();
  systemTheme.addEventListener("change", onSystemThemeChange);

  let disposed = false;
  const destroy = player.destroy;
  player.destroy = () => {
    if (disposed) return;
    disposed = true;
    releaseSoundBank(defaultSoundFont.url);
    themeObserver.disconnect();
    systemTheme.removeEventListener("change", onSystemThemeChange);
    players.delete(player);
    destroy();
    if (customSoundFontUrl) {
      releaseSoundBank(customSoundFontUrl);
      URL.revokeObjectURL(customSoundFontUrl);
    }
    shadow.innerHTML = "";
  };
  return player;
}

/**
 * Header, one lane per track and the transport, within 14 to 44 rem; with a chosen
 * track height (the page's or the visitor's) up to 64 rem before the lanes scroll.
 */
function fitHeightToTracks(
  target: HTMLElement,
  trackCount: number,
  trackHeight: number | undefined,
  bars: { heading: number; transport: number }
): void {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const lane =
    trackHeight !== undefined && Number.isFinite(trackHeight)
      ? Math.min(180, Math.max(52, Math.round(trackHeight)))
      : 88;
  const maxHeight = (trackHeight !== undefined ? 64 : 44) * rem;
  const content = bars.heading + Math.max(1, trackCount) * lane + bars.transport;
  const height = Math.min(maxHeight, Math.max(14 * rem, content));
  target.style.setProperty("--cp-midi-player-fit-height", `${height}px`);
}

/** A height attribute in px; anything that is not a number is ignored. */
function parsePixels(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const height = Number(value);
  return Number.isFinite(height) ? height : undefined;
}

async function beginDownload(suggestedName: string): Promise<AudioExportWriter> {
  const chunks: Uint8Array[] = [];
  const name = `${suggestedName}.wav`;
  return {
    write: async (chunk) => {
      chunks.push(chunk.slice());
    },
    finish: async () => {
      const url = URL.createObjectURL(new Blob(chunks as BlobPart[], { type: "audio/wav" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return name;
    },
    abort: () => {
      chunks.length = 0;
    }
  };
}

let registeredBanks = 0;

/** Make in-memory SoundFont bytes addressable like a URL for the shared bank cache. */
function registerSoundBank(bytes: ArrayBuffer): string {
  const key = `memory:soundfont-${++registeredBanks}`;
  soundBanks.set(key, Promise.resolve(bytes.slice(0)));
  return key;
}

async function fetchSoundBank(url: string, onProgress?: DownloadProgress): Promise<ArrayBuffer> {
  let pending = soundBanks.get(url);
  if (!pending) {
    const progress = { listeners: new Set<DownloadProgress>(), received: 0, total: undefined as number | undefined };
    soundBankProgress.set(url, progress);
    pending = downloadBuffer(url, (received, total) => {
      progress.received = received;
      progress.total = total;
      for (const listener of progress.listeners) listener(received, total);
    }).finally(() => {
      if (soundBankProgress.get(url) === progress) {
        soundBankProgress.delete(url);
      }
    });
    soundBanks.set(url, pending);
    pending.catch(() => {
      if (soundBanks.get(url) === pending) soundBanks.delete(url);
    });
  }
  const progress = soundBankProgress.get(url);
  if (onProgress && progress) {
    progress.listeners.add(onProgress);
    onProgress(progress.received, progress.total);
  }
  // The synthesizer takes ownership of the buffer it receives, so hand out copies.
  try {
    return (await pending).slice(0);
  } finally {
    if (onProgress) progress?.listeners.delete(onProgress);
  }
}

let fontInjected = false;
function ensureFontFace(url: string): void {
  if (fontInjected) {
    return;
  }
  fontInjected = true;
  const style = document.createElement("style");
  style.textContent = `@font-face { font-family: "JetBrains Mono"; font-style: normal; font-weight: 400 800; font-display: swap; src: url("${url}") format("truetype"); }`;
  document.head.append(style);
}

function readStorage(key: string | undefined): unknown {
  if (!key) {
    return undefined;
  }
  try {
    const value = localStorage.getItem(`cp-midi-player:${key}`);
    return value ? JSON.parse(value) : undefined;
  } catch {
    return undefined;
  }
}

function writeStorage(key: string | undefined, state: unknown): void {
  if (!key) {
    return;
  }
  try {
    localStorage.setItem(`cp-midi-player:${key}`, JSON.stringify(state));
  } catch {
    // Storage can be unavailable (private mode, sandboxed frames); state then lasts one visit.
  }
}

function ensureTrailingSlash(base: string): string {
  return !base || base.endsWith("/") ? base : `${base}/`;
}

function fileNameOf(url: string): string {
  try {
    return decodeURIComponent(new URL(url, document.baseURI).pathname.split("/").pop() || url);
  } catch {
    return url;
  }
}

const OBSERVED = [
  "src",
  "soundfont",
  "theme",
  "file-name",
  "persist-key",
  "view-mode",
  "track-rail",
  "piano-keys",
  "track-height",
  "heading-height",
  "transport-height",
  "preload",
  "no-preload",
  "no-export",
  "no-settings",
  "soundfont-menu",
  "no-exclusive",
  "asset-base",
  "background"
] as const;

/**
 * <cp-midi-player src="song.mid" audio="song.mp3"></cp-midi-player>
 *
 * Stems go in child elements, each becoming a mixer row that plays in step with the MIDI:
 * <cp-midi-player src="song.mid">
 *   <cp-midi-player-audio src="vocals.mp3" label="Vocals"></cp-midi-player-audio>
 * </cp-midi-player>
 *
 * So do marked stretches of time; changing them repaints without remounting:
 *   <cp-midi-player-region start="5.8" end="11.8"></cp-midi-player-region>
 *
 * Emits bubbling "play" and "pause" events; exposes play(), pause(), stop(), seek(), currentTime.
 */
export class CpMidiPlayerElement extends HTMLElement {
  static observedAttributes = [...OBSERVED, "audio", "audio-label", "audio-offset"];
  #player: CpMidiPlayer | undefined;
  #scheduled = false;
  #childObserver: MutationObserver | undefined;
  /** False until the first mount, so upgrade-time attribute callbacks do not mount twice. */
  #initialized = false;
  /** A background set as an object, which an attribute cannot hold. */
  #drawnBackground: CanvasImageSource | undefined;

  get player(): CpMidiPlayer | undefined {
    return this.#player;
  }
  get currentTime(): number {
    return this.#player?.currentTime ?? 0;
  }
  set currentTime(seconds: number) {
    this.#player?.seek(seconds);
  }
  get duration(): number {
    return this.#player?.duration ?? 0;
  }
  get playing(): boolean {
    return this.#player?.playing ?? false;
  }
  /**
   * The background behind the notes. A string is the `background` attribute; a canvas
   * or image replaces it. Whichever was set last counts, and null removes both.
   */
  get background(): BackgroundSource | null {
    return this.#drawnBackground ?? this.getAttribute("background");
  }
  set background(value: BackgroundSource | null | undefined) {
    if (typeof value === "string") {
      this.setAttribute("background", value);
      return;
    }
    this.removeAttribute("background");
    this.#drawnBackground = value ?? undefined;
    this.#player?.setBackground(value);
  }
  play(): Promise<void> {
    return this.#player?.play() ?? Promise.resolve();
  }
  pause(): void {
    this.#player?.pause();
  }
  stop(): void {
    this.#player?.stop();
  }
  seek(seconds: number): void {
    this.#player?.seek(seconds);
  }

  connectedCallback(): void {
    // Set before the script defined the element, the value hides the accessor.
    if (Object.hasOwn(this, "background")) {
      const { background } = this;
      delete (this as { background?: unknown }).background;
      this.background = background;
    }
    this.#childObserver ??= new MutationObserver((records) => {
      if (!this.#initialized) {
        return;
      }
      if (records.some(changesAudio)) {
        this.#scheduleRemount();
      } else {
        // Regions only need a repaint; playback carries on.
        this.#player?.setRegions(this.#regions());
      }
    });
    this.#childObserver.observe(this, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [...AUDIO_ATTRIBUTES, ...REGION_ATTRIBUTES]
    });
    if (document.readyState === "loading") {
      // Children are not parsed yet when a classic script upgrades the element early.
      document.addEventListener(
        "DOMContentLoaded",
        () => {
          this.#initialized = true;
          this.#scheduleRemount();
        },
        { once: true }
      );
      return;
    }
    this.#initialized = true;
    this.#remount();
  }
  disconnectedCallback(): void {
    this.#initialized = false;
    this.#childObserver?.disconnect();
    this.#player?.destroy();
    this.#player = undefined;
  }
  attributeChangedCallback(name: string, oldValue: string | null, value: string | null): void {
    if (name === "background") {
      if (oldValue !== value) {
        this.#drawnBackground = undefined;
        this.#player?.setBackground(value);
      }
      return;
    }
    if (oldValue === value || !this.isConnected) {
      return;
    }
    if (name === "theme" || !this.#initialized) {
      return;
    }
    this.#scheduleRemount();
  }

  #scheduleRemount(): void {
    if (!this.isConnected) {
      return;
    }
    // Batch several changes made in one task into a single remount.
    if (!this.#scheduled) {
      this.#scheduled = true;
      queueMicrotask(() => {
        this.#scheduled = false;
        this.#remount();
      });
    }
  }

  #remount(): void {
    if (!this.isConnected) return;
    this.#player?.destroy();
    this.#player = undefined;
    const src = this.getAttribute("src");
    if (!src) {
      return;
    }
    const viewMode = this.getAttribute("view-mode");
    const trackRail = this.getAttribute("track-rail");
    this.#player = mount(this, {
      src,
      fileName: this.getAttribute("file-name") ?? undefined,
      soundFont: this.getAttribute("soundfont") ?? undefined,
      persistKey: this.getAttribute("persist-key") ?? undefined,
      viewMode:
        viewMode === "arrangement" || viewMode === "piano-roll" ? viewMode : undefined,
      trackRail:
        trackRail === "open" || trackRail === "collapsed" || trackRail === "hidden"
          ? trackRail
          : undefined,
      pianoKeys: this.hasAttribute("piano-keys"),
      trackHeight: parsePixels(this.getAttribute("track-height")),
      headingHeight: parsePixels(this.getAttribute("heading-height")),
      transportHeight: parsePixels(this.getAttribute("transport-height")),
      settingsPanel: !this.hasAttribute("no-settings"),
      preloadSoundFont: !this.hasAttribute("no-preload"),
      wavExport: !this.hasAttribute("no-export"),
      soundFontMenu: this.hasAttribute("soundfont-menu"),
      exclusive: !this.hasAttribute("no-exclusive"),
      assetBase: this.getAttribute("asset-base") ?? undefined,
      audioTracks: this.#audioTracks(),
      regions: this.#regions(),
      background: this.background ?? undefined
    });
  }

  #regions(): RegionSource[] {
    return Array.from(this.querySelectorAll(REGION_TAG), (child) => ({
      start: parseRegionTime(child.getAttribute("start")),
      end: parseRegionTime(child.getAttribute("end")),
      ruler: parseRulerMark(child.getAttribute("ruler")),
      notes: parseNotesMark(child.getAttribute("notes")),
      color: child.getAttribute("color") ?? undefined,
      tracks: parseRegionTracks(child.getAttribute("tracks"))
    }));
  }

  #audioTracks(): AudioTrackSource[] {
    const tracks: AudioTrackSource[] = [];
    const mix = this.getAttribute("audio");
    if (mix) {
      tracks.push({
        url: mix,
        label: this.getAttribute("audio-label") ?? "Audio",
        offset: parseOffset(this.getAttribute("audio-offset"))
      });
    }
    for (const child of this.querySelectorAll(AUDIO_TAG)) {
      const src = child.getAttribute("src");
      if (src) {
        tracks.push({
          url: src,
          label: child.getAttribute("label") ?? fileNameOf(src),
          offset: parseOffset(child.getAttribute("offset")),
          beforeMidiTrack: child.hasAttribute("before-midi-track")
            ? Number(child.getAttribute("before-midi-track")) : undefined
        });
      }
    }
    return tracks;
  }
}

/** Whether a change below the player concerns its recordings, which are loaded at mount. */
function changesAudio(record: MutationRecord): boolean {
  if (record.type === "attributes") {
    return (
      AUDIO_ATTRIBUTES.includes(record.attributeName ?? "") &&
      !(record.target as Element).matches(REGION_TAG)
    );
  }
  return [...record.addedNodes, ...record.removedNodes].some(
    (node) =>
      node instanceof Element &&
      (node.matches(AUDIO_TAG) || node.querySelector(AUDIO_TAG) !== null)
  );
}

function parseOffset(value: string | null): number {
  const seconds = Number(value);
  return value !== null && Number.isFinite(seconds) ? seconds : 0;
}

export function defineElement(tagName = "cp-midi-player"): void {
  if (!customElements.get(tagName)) {
    customElements.define(tagName, class extends CpMidiPlayerElement {});
  }
}

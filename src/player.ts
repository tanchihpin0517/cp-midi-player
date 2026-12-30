import { idleAudioEngines } from "./idle-audio-engines";
import { downloadBuffer, type DownloadProgress } from "./download";
import {
  createFallbackWorkletCreator,
  needsWorkletFallback,
  type FallbackWorkletNode,
  type WorkletNodeCreator
} from "./worklet-fallback";
import {
  Sequencer,
  WorkletSynthesizer,
  audioBufferToWav
} from "spessasynth_lib";
import { BasicMIDI } from "spessasynth_core";
import {
  getArrangementCanvasHeight,
  getArrangementNoteRect,
  getArrangementTrackOrder,
  getPianoRollCanvasHeight
} from "./arrangement-view";
import {
  BackgroundLoader,
  getImageSize,
  getVisibleImageColumns,
  type Background,
  type BackgroundSource
} from "./background";
import {
  parseCanonicalMidi,
  type CanonicalMidiDocument,
  type CanonicalTrack
} from "./canonical-midi";
import {
  getInstrumentFamilyClass,
  getInstrumentFamilyColor,
  getInstrumentThumbnailIndex,
  resolveInstrumentFamily
} from "./instrument-thumbnails";
import { getInstrumentIconSvg } from "./instrument-icons";
import { getActiveNotesAtTime } from "./note-chase";
import { getGMProgramFamily } from "./gm-programs";
import { ticksToMeasures, signatureAtTick } from "./musical-time";
import { resolvePianoRollSeek } from "./piano-roll-seek";
import { getMidiPitchRange } from "./pitch-range";
import { buildPlaybackMidi } from "./playback-midi";
import {
  CHOIR_AAHS_PROGRAM,
  findPresetByKey,
  getDefaultTrackPreset,
  presetKey,
  type SoundFontPreset,
  type TrackPresetSelection
} from "./track-preset";
import { resolvePreset } from "./preset-resolution";
import {
  mergeSpans,
  regionCoversLane,
  resolveRegions,
  setRegionColor,
  spansOutside,
  type Region,
  type RegionSource,
  type Span
} from "./regions";
import {
  centerViewWindow,
  followPlaybackView,
  panViewWindow,
  resetViewWindowToStart,
  zoomViewWindow
} from "./view-window";
import { MAX_TRACK_GAIN, updateTrackGain } from "./track-mixer";
import {
  getAudibleTrackIds,
  getEngineTrackIds,
  hasSoloedTracks,
  haveSameTrackIds,
  isTrackAudible,
  toggleTrackMute,
  toggleTrackSolo
} from "./track-audibility";
import {
  chooseRulerSubdivision,
  getRulerTickLength
} from "./timeline-ruler";
import {
  resumeTransport,
  seekTransport
} from "./transport-clock";
import { PlaybackCoordinator } from "./playback-coordinator";
import {
  computeWaveformPeaks,
  isMasterClockSettled,
  planAudioSync,
  type ClockSample
} from "./audio-sync";
import {
  DEFAULT_ARRANGEMENT_TRACK_HEIGHT,
  DEFAULT_PIANO_ROLL_ROW_HEIGHT,
  MIN_PIANO_ROLL_ROW_HEIGHT,
  MAX_PIANO_ROLL_ROW_HEIGHT,
  CURRENT_PRESET_DEFAULTS_VERSION,
  collectViewerTrackState,
  normalizeViewerState,
  type PersistedViewerState,
  type ViewerMode
} from "./viewer-state";
import {
  clampBarHeight,
  DEFAULT_HEADING_HEIGHT,
  DEFAULT_TRANSPORT_HEIGHT,
  HEADING_HEIGHT_RANGE,
  TRANSPORT_HEIGHT_RANGE
} from "./bar-heights";

export type SoundFontSource = {
  url: string;
  label: string;
  custom: boolean;
};

export type AudioExportWriter = {
  write(chunk: Uint8Array): Promise<void>;
  /** Resolves with the saved file name once the export is durable. */
  finish(): Promise<string | undefined>;
  abort(message: string): void;
};

/** Everything the player needs from its surroundings (VS Code, a web page, ...). */
export type PlayerHost = {
  loadState?(): unknown;
  saveState?(state: PersistedViewerState): void;
  persistViewMode?(viewMode: ViewerMode): void;
  /** Ask the host for another bank; the host answers with player.setSoundFont(). */
  requestSoundFont?(kind: "default" | "custom"): void;
  /** Resolves undefined when the user cancels. Omit to hide WAV export. */
  beginAudioExport?(suggestedName: string): Promise<AudioExportWriter | undefined>;
  fetchSoundBank?(url: string, onProgress?: DownloadProgress): Promise<ArrayBuffer>;
  onPlaybackChange?(playing: boolean): void;
};

/** A recording that plays in step with the MIDI, e.g. the source mix or a stem. */
export type AudioTrackSource = {
  url: string;
  label: string;
  /** Seconds into the MIDI where the recording starts (negative trims its start). */
  offset?: number;
  /** Display before this MIDI track (1-based). Omit to display above all MIDI. */
  beforeMidiTrack?: number;
};

export type PlayerConfig = {
  /** Element the player renders into. */
  app: HTMLElement;
  /** Receives global shortcuts (Space, Escape, menu arrows). */
  keyboardTarget: EventTarget;
  /** Receives outside clicks that close the SoundFont menu. */
  pointerTarget: EventTarget;
  midi: string | ArrayBuffer;
  fileName: string;
  workletUrl: string;
  soundFont?: SoundFontSource;
  /** Load the bank immediately instead of on first play or export. */
  preloadSoundFont?: boolean;
  /** Explicit starting state; its view mode overrides a remembered one. */
  viewerState?: unknown;
  /** View used when neither viewerState nor saved state names one. */
  defaultViewMode?: ViewerMode;
  /**
   * The track rail: "open" (default) or "collapsed" to its instrument icons, which
   * a visitor can toggle and saved state remembers; "hidden" removes it and its toggle.
   */
  trackRail?: TrackRailMode;
  /** Draw a piano keyboard beside the Roll view's pitch rows. Off by default. */
  pianoKeys?: boolean;
  /**
   * Starting track height in the Tracks view, 52–180 px; without it rows fit the
   * player's height. A height the visitor picks (and saved state keeps) wins.
   */
  trackHeight?: number;
  /**
   * Height of the top bar (the rail's heading and the ruler), 24–64 px. Without it
   * 36 px. Its controls shrink to fit.
   */
  headingHeight?: number;
  /**
   * Height of the transport, 32–96 px; without it 48 px. Its controls shrink to fit.
   * It stays one line at every width.
   */
  transportHeight?: number;
  /**
   * A gear button in the transport opens display settings (bar heights, track and
   * row height) for visitors, with a reset to the page's values. Default true.
   */
  settingsPanel?: boolean;
  audioTracks?: readonly AudioTrackSource[];
  /** Stretches of time to mark on the notes and the ruler. */
  regions?: readonly RegionSource[];
  /**
   * Drawn behind the notes: a CSS color, or an image (URL or CanvasImageSource)
   * stretched over the whole piece and every track or pitch row.
   */
  background?: BackgroundSource;
  host: PlayerHost;
};

export type TrackRailMode = "open" | "collapsed" | "hidden";

export type CpMidiPlayer = {
  readonly duration: number;
  /** MIDI tracks plus audio tracks, once ready has resolved. */
  readonly trackCount: number;
  /** The track height the page or the visitor chose, in px; undefined while tracks fit the player. */
  readonly trackHeight: number | undefined;
  readonly currentTime: number;
  readonly playing: boolean;
  readonly ready: Promise<void>;
  play(): Promise<void>;
  pause(): void;
  stop(): void;
  seek(seconds: number): void;
  /** Repaint the canvas, e.g. after the theme changed; colors are read from CSS. */
  redraw(): void;
  setSoundFont(source: SoundFontSource): void;
  /** Replace the marked regions. Only repaints, so playback carries on. */
  setRegions(regions: readonly RegionSource[]): void;
  /** Replace the background, or remove it. Only repaints, so playback carries on. */
  setBackground(background: BackgroundSource | null | undefined): void;
  destroy(): void;
};

type TrackModel = CanonicalTrack & {
  resolvedPreset?: string;
  presetFallback: boolean;
  presetOverride: TrackPresetSelection | null;
  enabled: boolean;
  solo: boolean;
  gain: number;
  color: string;
};

type AudioTrackModel = {
  beforeMidiTrack?: number;
  id: string;
  label: string;
  url: string;
  offset: number;
  enabled: boolean;
  solo: boolean;
  gain: number;
  color: string;
  rgb: string;
  status: "loading" | "ready" | "error";
  buffer?: AudioBuffer;
  peaks?: Float32Array;
  output?: GainNode;
  source?: AudioBufferSourceNode;
  /** Context time at which the source plays sourceBufferOffset. */
  sourceStartTime: number;
  sourceBufferOffset: number;
};

/** Recordings get quieter tones than MIDI families: slate, sand, sage, mauve. */
const AUDIO_TRACK_RGB = ["110, 124, 148", "160, 133, 90", "95, 148, 136", "142, 122, 166"];
const WAVEFORM_BINS_PER_SECOND = 40;
const AUDIO_DECODE_SAMPLE_RATE = 44_100;
/** Muted tracks keep their notes on screen at this fraction of normal opacity. */
const MUTED_NOTE_ALPHA = 0.22;
/** Each arrangement lane is washed in its track's color at this opacity. */
const LANE_TINT_ALPHA = 0.06;
/** A region's tint, behind the notes ("fill") and on the ruler ("tint"). */
const REGION_TINT_ALPHA = 0.13;
/** How much of the background covers the notes outside "fade" regions. */
const REGION_FADE_ALPHA = 0.68;
/** Height of a "band" on the ruler's floor. */
const REGION_BAND_HEIGHT = 6;

type SoundFontState = "missing" | "loading" | "ready" | "error";

export function createCpMidiPlayer(config: PlayerConfig): CpMidiPlayer {
const { app, host } = config;
const initialViewerState = normalizeViewerState(config.viewerState);
const localViewerState = normalizeViewerState(host.loadState?.());
const savedViewerState = mergeViewerState(
  initialViewerState,
  localViewerState
);

const midiSource = config.midi;
const fileName = config.fileName;
const workletUri = config.workletUrl;
let soundFontUri = config.soundFont?.url ?? "";
let soundFontLabel = config.soundFont?.label ?? "Choose SoundFont";
let soundFontIsCustom = config.soundFont?.custom ?? false;

let midiDocument: CanonicalMidiDocument;
let tracks: TrackModel[] = [];
const playback = new PlaybackCoordinator();
let viewStart = 0;
let viewEnd = 1;
let minPitch = 21;
let maxPitch = 108;
let soundFontState: SoundFontState = "missing";
let soundFontLoadPromise: Promise<boolean> | undefined;
let loadedSoundBank: ArrayBuffer | undefined;
let audioContext: AudioContext | undefined;
let synthesizer: WorkletSynthesizer | undefined;
let sequencer: Sequencer | undefined;
let rebuildQueue = Promise.resolve();
let animationFrame = 0;
let followPlayhead = savedViewerState.followPlayhead ?? true;
let viewMode: ViewerMode =
  initialViewerState.viewMode ??
  savedViewerState.viewMode ??
  config.defaultViewMode ??
  "arrangement";
let arrangementTrackHeight =
  savedViewerState.arrangementTrackHeight ??
  DEFAULT_ARRANGEMENT_TRACK_HEIGHT;
let arrangementTrackHeightManual = savedViewerState.arrangementTrackHeightManual ??
  (savedViewerState.arrangementTrackHeight !== undefined &&
    savedViewerState.arrangementTrackHeight !== DEFAULT_ARRANGEMENT_TRACK_HEIGHT);
// The page's track height applies until the visitor picks one. It is not saved as
// theirs, so a later change to the page reaches returning visitors too.
let arrangementTrackHeightFromPage = false;
if (
  config.trackHeight !== undefined &&
  Number.isFinite(config.trackHeight) &&
  !arrangementTrackHeightManual
) {
  arrangementTrackHeight = clamp(Math.round(config.trackHeight), 52, 180);
  arrangementTrackHeightManual = true;
  arrangementTrackHeightFromPage = true;
}
let pianoRollRowHeight =
  savedViewerState.pianoRollRowHeight ?? DEFAULT_PIANO_ROLL_ROW_HEIGHT;
// Like tracks, pitch rows fit the view until the visitor sets a height. Saved state
// from before the flag counts as set when it differs from the old default.
let pianoRollRowHeightManual =
  savedViewerState.pianoRollRowHeightManual ??
  (savedViewerState.pianoRollRowHeight !== undefined &&
    savedViewerState.pianoRollRowHeight !== DEFAULT_PIANO_ROLL_ROW_HEIGHT);
// The visitor's remembered choice wins over the page's starting state.
let trackRailCollapsed =
  localViewerState.trackRailCollapsed ?? config.trackRail === "collapsed";
const trackRailHidden = config.trackRail === "hidden";
// Bar heights: a visitor's pick in the settings panel wins over the page's, and
// Reset returns to the page's. player.css sizes the bars and their controls.
const pageHeadingHeight = clampBarHeight(config.headingHeight, HEADING_HEIGHT_RANGE);
const pageTransportHeight = clampBarHeight(config.transportHeight, TRANSPORT_HEIGHT_RANGE);
let visitorHeadingHeight = savedViewerState.headingHeight;
let visitorTransportHeight = savedViewerState.transportHeight;
applyBarHeights();
/** The page's track height, for Reset; undefined lets tracks fit the player. */
const pageTrackHeight =
  config.trackHeight !== undefined && Number.isFinite(config.trackHeight)
    ? clamp(Math.round(config.trackHeight), 52, 180)
    : undefined;
const settingsPanelEnabled = config.settingsPanel !== false;
/** Width of the optional keyboard at the left of the Roll view; 0 without it. */
const pianoKeyboardWidth = config.pianoKeys ? 48 : 0;
let exportingAudio = false;
let destroyed = false;
let engineGeneration = 0;
let playRequest = 0;
let startingPlayback = 0;
let engineLoading = false;
let engineLoadQueue = Promise.resolve(false);
const pendingSequenceLoads = new Set<() => void>();
const idleEngineKey = {};

function releaseEngine(): void {
  idleAudioEngines.cancel(idleEngineKey);
  for (const resolve of pendingSequenceLoads) resolve();
  pendingSequenceLoads.clear();
  for (const track of audioTracks) {
    stopAudioSource(track);
    track.output?.disconnect();
    track.output = undefined;
  }
  sequencer?.pause();
  synthesizer?.destroy();
  const context = audioContext;
  sequencer = undefined;
  synthesizer = undefined;
  audioContext = undefined;
  loadedSoundBank = undefined;
  if (!engineLoading) soundFontLoadPromise = undefined;
  playback.engineSeekPending = true;
  if (context && context.state !== "closed") void context.close().catch(() => {});
  if (!destroyed && soundFontState === "ready") setSoundFontState("missing", "");
}

function retireIdleEngine(): void {
  if (!destroyed && audioContext && !playback.playing && !playback.rebuilding &&
      !exportingAudio && !engineLoading && startingPlayback === 0) {
    idleAudioEngines.retire(idleEngineKey, releaseEngine);
  }
}
let canvasLabelSize = "10px";
let regionSources = config.regions ?? [];
/** regionSources cut to the piece; empty until the MIDI is read. */
let regions: Region[] = [];
/** The page's background once it can be painted; undefined while it loads. */
let pageBackground: Background | undefined;
const backgroundLoader = new BackgroundLoader((next) => {
  pageBackground = next;
  repaint();
});
const disposers: Array<() => void> = [];
const audioTracks: AudioTrackModel[] = (config.audioTracks ?? []).map(
  (source, index): AudioTrackModel => {
    return {
      id: `audio:${index}`,
      label: source.label,
      beforeMidiTrack: source.beforeMidiTrack,
      url: source.url,
      offset: source.offset ?? 0,
      enabled: true,
      solo: false,
      gain: 1,
      rgb: AUDIO_TRACK_RGB[index % AUDIO_TRACK_RGB.length]!,
      color: `rgb(${AUDIO_TRACK_RGB[index % AUDIO_TRACK_RGB.length]!})`,
      status: "loading",
      sourceStartTime: 0,
      sourceBufferOffset: 0
    };
  }
);
let canvas: HTMLCanvasElement;
let canvasScroll: HTMLDivElement;
let scrubber: HTMLInputElement;
let timeReadout: HTMLElement;
let positionReadout: HTMLElement;
let playButton: HTMLButtonElement;
let playIcon: SVGElement;
let pauseIcon: SVGElement;
let followPlayheadButton: HTMLButtonElement;
let followPlayheadState: HTMLElement;
let soundFontButton: HTMLButtonElement;
let soundFontModeElement: HTMLElement;
let soundFontMenu: HTMLElement;
let defaultSoundFontOption: HTMLButtonElement;
let customSoundFontOption: HTMLButtonElement;
let statusToast: HTMLElement;
let pianoRollModeButton: HTMLButtonElement;
let arrangementModeButton: HTMLButtonElement;
let verticalScaleControl: HTMLLabelElement;
let trackRailToggle: HTMLButtonElement;
let viewHeightSlider: HTMLInputElement;
let exportButton: HTMLButtonElement;
let settingsButton: HTMLButtonElement;
let settingsPanel: HTMLElement;
let settingsReset: HTMLButtonElement;
let headingSetting: HTMLInputElement;
let transportSetting: HTMLInputElement;
let trackHeightSetting: HTMLInputElement;
let rowHeightSetting: HTMLInputElement;

// Start after the rest of this function has run: with in-memory MIDI there is no await
// before rendering, and the state declared below must exist by then.
const ready = Promise.resolve().then(initialize);
backgroundLoader.set(config.background);

async function initialize(): Promise<void> {
  try {
    let binary: ArrayBuffer;
    if (typeof midiSource === "string") {
      const response = await fetch(midiSource);
      if (!response.ok) {
        throw new Error(`${fileName} could not be read (HTTP ${response.status}).`);
      }
      binary = await response.arrayBuffer();
    } else {
      binary = midiSource;
    }
    if (destroyed) return;
    midiDocument = parseCanonicalMidi(binary.slice(0), fileName);
    createTrackModels();
    if (tracks.length === 0) {
      renderEmptyState();
      return;
    }
    viewEnd = Math.max(midiDocument.duration, 0.001);
    regions = resolveRegions(regionSources, midiDocument.duration);
    updatePitchRange();
    renderApplication();
    bindApplication();
    renderAll();
    app.setAttribute("aria-busy", "false");
    for (const audioTrack of audioTracks) {
      void loadAudioTrack(audioTrack);
    }

    if (soundFontUri && config.preloadSoundFont !== false) {
      soundFontLoadPromise = loadSoundFont(soundFontUri, soundFontLabel);
      await soundFontLoadPromise;
    } else if (!soundFontUri) {
      setSoundFontState(
        "missing",
        "Choose a SoundFont to hear the instruments in this MIDI file."
      );
      window.setTimeout(hideStatus, 3600);
    }

  } catch (error) {
    if (!destroyed) renderError(error);
  }
}

function createTrackModels(): void {
  tracks = midiDocument.tracks.map((track, visualIndex): TrackModel => {
      const savedTrack = savedViewerState.tracks?.[track.id];
      const solo = savedTrack?.solo ?? false;
      return {
        ...track,
        presetFallback: false,
        presetOverride: getInitialTrackPreset(track, savedTrack?.presetOverride),
        enabled: solo || (savedTrack?.enabled ?? true),
        solo,
        gain: clamp(
          savedTrack?.gain ?? 1,
          0,
          MAX_TRACK_GAIN
        ),
        color: getInstrumentFamilyColor(
          track.instrumentFamily,
          track.isDrums,
          visualIndex
        )
      };
    });
}

function getInitialTrackPreset(
  track: CanonicalTrack,
  savedPreset: TrackPresetSelection | null | undefined
): TrackPresetSelection | null {
  const isOldTightDefault =
    (savedViewerState.presetDefaultsVersion ?? 0) <
      CURRENT_PRESET_DEFAULTS_VERSION &&
    track.program === CHOIR_AAHS_PROGRAM &&
    savedPreset?.program === 53 &&
    savedPreset.bankMSB === 0 &&
    savedPreset.bankLSB === 0 &&
    savedPreset.name === "Voice Oohs";
  if (savedPreset === undefined || isOldTightDefault) {
    return getDefaultTrackPreset(track);
  }
  return savedPreset;
}

function renderApplication(): void {
  app.innerHTML = `
    <main class="app-shell">
      <aside class="track-rail" aria-label="MIDI tracks">
        <header class="section-heading">
          <button class="rail-toggle" id="track-rail-toggle" type="button" aria-controls="track-list">
            <svg class="view-tools-icon" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M7.75 4 3.75 8l4 4M12.25 4l-4 4 4 4"/>
            </svg>
          </button>
          <h1>Tracks</h1>
          <span class="track-count">${tracks.length + audioTracks.length}</span>
          <div class="view-mode-switch" role="group" aria-label="MIDI view mode">
            <button id="view-arrangement" class="view-mode-button" type="button" aria-pressed="${viewMode === "arrangement"}" title="Track arrangement view">Tracks</button>
            <button id="view-piano-roll" class="view-mode-button" type="button" aria-pressed="${viewMode === "piano-roll"}" title="Piano roll view">Roll</button>
          </div>
        </header>
        <div class="track-list" id="track-list"></div>
      </aside>
      <section class="piano-roll-region" aria-label="MIDI visualization">
        <div class="canvas-scroll" id="canvas-scroll">
          <canvas id="piano-roll" tabindex="0" aria-label="Multi-track MIDI piano roll. Click a note to restart it, or click empty space to seek."></canvas>
        </div>
      </section>
      <footer class="transport" aria-label="MIDI transport">
        <div class="transport-cluster">
          <div class="transport-buttons">
            <button class="transport-button" id="go-start" type="button" aria-label="Go to start" title="Go to start">
              <svg class="transport-icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4 3.25v9.5M12.25 3.75 6.5 8l5.75 4.25z"/>
              </svg>
            </button>
            <button class="transport-button primary" id="play" type="button" aria-label="Play" title="Play (Space)">
              <svg class="transport-icon transport-icon-fill" id="play-icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M5 3.35v9.3a.75.75 0 0 0 1.14.64l7.4-4.65a.75.75 0 0 0 0-1.28l-7.4-4.65A.75.75 0 0 0 5 3.35z"/>
              </svg>
              <svg class="transport-icon transport-icon-fill" id="pause-icon" viewBox="0 0 16 16" aria-hidden="true" hidden>
                <rect x="4" y="3" width="2.75" height="10" rx="0.75"/>
                <rect x="9.25" y="3" width="2.75" height="10" rx="0.75"/>
              </svg>
            </button>
            <button class="transport-button" id="stop" type="button" aria-label="Stop" title="Stop">
              <svg class="transport-icon transport-icon-fill" viewBox="0 0 16 16" aria-hidden="true">
                <rect x="3.75" y="3.75" width="8.5" height="8.5" rx="1.5"/>
              </svg>
            </button>
          </div>
          <button class="transport-follow-toggle" id="follow-playhead" type="button" aria-pressed="${followPlayhead}" title="Keep the playhead in view">
            <span class="transport-follow-dot" aria-hidden="true"></span>
            <span class="transport-follow-label">Follow</span>
            <span class="visually-hidden" id="follow-playhead-state">${followPlayhead ? "On" : "Off"}</span>
          </button>
        </div>
        <div class="time-group" aria-live="off">
          <span class="time-readout" id="time-readout">00:00.000</span>
          <span class="position-readout" id="position-readout">1.1.000</span>
        </div>
        <input class="scrubber range-input" id="scrubber" type="range" min="0" max="${midiDocument.duration}" value="0" step="0.001" aria-label="Playback position">
        <button class="soundfont-button" id="soundfont-button" type="button" data-state="missing" aria-haspopup="menu" aria-expanded="false">
          <span class="soundfont-dot" aria-hidden="true"></span>
          <span class="soundfont-title">
            <span class="soundfont-title-full">SoundFont</span>
            <span class="soundfont-title-short">SF</span>
          </span>
          <span class="soundfont-mode" id="soundfont-mode">${soundFontIsCustom ? "Custom" : "Default"}</span>
          <svg class="soundfont-chevron" viewBox="0 0 12 12" aria-hidden="true">
            <path d="m2.5 4.25 3.5 3.5 3.5-3.5"/>
          </svg>
        </button>
        <div class="view-zoom" role="group" aria-label="View size">
          <label class="track-height-control" id="view-height-control" title="Vertical scale">
            <svg class="view-tools-icon" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 2.5v11M5.5 5 8 2.5 10.5 5M5.5 11 8 13.5l2.5-2.5"/>
            </svg>
            <input class="range-input" id="view-height" type="range" min="${MIN_PIANO_ROLL_ROW_HEIGHT}" max="${MAX_PIANO_ROLL_ROW_HEIGHT}" step="1" value="${pianoRollRowHeight}" aria-label="Piano roll row height">
          </label>
          <div class="zoom-buttons" role="group" aria-label="Zoom">
            <button id="zoom-out" type="button" aria-label="Zoom out">
              <svg class="view-tools-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9"/></svg>
            </button>
            <button id="fit-view" type="button" aria-label="Fit full MIDI">Fit</button>
            <button id="zoom-in" type="button" aria-label="Zoom in">
              <svg class="view-tools-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9M8 3.5v9"/></svg>
            </button>
          </div>
        </div>
        <div class="transport-actions">
          <button class="export-button" id="export-audio" type="button" title="Export WAV: the audible tracks at their current volumes">
            <svg class="transport-icon" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 2.5v7M5.25 7.25 8 10l2.75-2.75M3 12.5h10"/>
            </svg>
            <span class="visually-hidden">Export WAV</span>
          </button>
          <button class="settings-button" id="settings-button" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="settings-panel" title="Display settings">
            <svg class="transport-icon" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M6.9 3.23 7.08 1.46A6.6 6.6 0 0 1 8.92 1.46L9.1 3.23A4.9 4.9 0 0 1 10.6 3.84L11.97 2.73A6.6 6.6 0 0 1 13.27 4.03L12.16 5.4A4.9 4.9 0 0 1 12.77 6.9L14.54 7.08A6.6 6.6 0 0 1 14.54 8.92L12.77 9.1A4.9 4.9 0 0 1 12.16 10.6L13.27 11.97A6.6 6.6 0 0 1 11.97 13.27L10.6 12.16A4.9 4.9 0 0 1 9.1 12.77L8.92 14.54A6.6 6.6 0 0 1 7.08 14.54L6.9 12.77A4.9 4.9 0 0 1 5.4 12.16L4.03 13.27A6.6 6.6 0 0 1 2.73 11.97L3.84 10.6A4.9 4.9 0 0 1 3.23 9.1L1.46 8.92A6.6 6.6 0 0 1 1.46 7.08L3.23 6.9A4.9 4.9 0 0 1 3.84 5.4L2.73 4.03A6.6 6.6 0 0 1 4.03 2.73L5.4 3.84A4.9 4.9 0 0 1 6.9 3.23Z"/>
              <circle cx="8" cy="8" r="1.9"/>
            </svg>
            <span class="visually-hidden">Display settings</span>
          </button>
        </div>
      </footer>
      <div class="soundfont-menu" id="soundfont-menu" role="menu" aria-label="Choose SoundFont" hidden>
        <button class="soundfont-option" id="soundfont-default" type="button" role="menuitemradio" aria-checked="${!soundFontIsCustom}">
          <span>Default</span>
        </button>
        <button class="soundfont-option" id="soundfont-custom" type="button" role="menuitemradio" aria-checked="${soundFontIsCustom}">
          <span>Custom…</span>
        </button>
      </div>
      <section class="settings-panel" id="settings-panel" role="dialog" aria-labelledby="settings-title" hidden>
        <header class="settings-header">
          <h2 id="settings-title">Display</h2>
          <button class="settings-reset" id="settings-reset" type="button" title="Back to this page's starting sizes">Reset to defaults</button>
        </header>
        <label class="settings-row">
          <span>Top bar</span>
          <input class="range-input" id="setting-heading" type="range" min="${HEADING_HEIGHT_RANGE[0]}" max="${HEADING_HEIGHT_RANGE[1]}" step="1">
          <output for="setting-heading"></output>
        </label>
        <label class="settings-row">
          <span>Transport</span>
          <input class="range-input" id="setting-transport" type="range" min="${TRANSPORT_HEIGHT_RANGE[0]}" max="${TRANSPORT_HEIGHT_RANGE[1]}" step="1">
          <output for="setting-transport"></output>
        </label>
        <label class="settings-row">
          <span>Track height</span>
          <input class="range-input" id="setting-track-height" type="range" min="52" max="180" step="1">
          <output for="setting-track-height"></output>
        </label>
        <label class="settings-row">
          <span>Roll row height</span>
          <input class="range-input" id="setting-row-height" type="range" min="${MIN_PIANO_ROLL_ROW_HEIGHT}" max="${MAX_PIANO_ROLL_ROW_HEIGHT}" step="1">
          <output for="setting-row-height"></output>
        </label>
      </section>
      <div class="status-toast" id="status-toast" role="status" hidden></div>
    </main>
  `;

  canvas = requireElement("#piano-roll");
  canvasScroll = requireElement("#canvas-scroll");
  scrubber = requireElement("#scrubber");
  timeReadout = requireElement("#time-readout");
  positionReadout = requireElement("#position-readout");
  playButton = requireElement("#play");
  playIcon = requireElement("#play-icon");
  pauseIcon = requireElement("#pause-icon");
  followPlayheadButton = requireElement("#follow-playhead");
  followPlayheadState = requireElement("#follow-playhead-state");
  soundFontButton = requireElement("#soundfont-button");
  soundFontModeElement = requireElement("#soundfont-mode");
  soundFontMenu = requireElement("#soundfont-menu");
  defaultSoundFontOption = requireElement("#soundfont-default");
  customSoundFontOption = requireElement("#soundfont-custom");
  statusToast = requireElement("#status-toast");
  pianoRollModeButton = requireElement("#view-piano-roll");
  arrangementModeButton = requireElement("#view-arrangement");
  verticalScaleControl = requireElement("#view-height-control");
  trackRailToggle = requireElement("#track-rail-toggle");
  viewHeightSlider = requireElement("#view-height");
  exportButton = requireElement("#export-audio");
  exportButton.hidden = !host.beginAudioExport;
  settingsButton = requireElement("#settings-button");
  settingsPanel = requireElement("#settings-panel");
  settingsReset = requireElement("#settings-reset");
  headingSetting = requireElement("#setting-heading");
  transportSetting = requireElement("#setting-transport");
  trackHeightSetting = requireElement("#setting-track-height");
  rowHeightSetting = requireElement("#setting-row-height");
  settingsButton.hidden = !settingsPanelEnabled;
  // Narrow transports drop the ↕ slider when the settings panel offers the same.
  requireElement<HTMLElement>(".transport").dataset.settings = settingsPanelEnabled
    ? "on"
    : "off";
  // The SoundFont menu exists only when the host can switch banks; otherwise the
  // page's author has chosen the bank and the control would be noise.
  if (!host.requestSoundFont) {
    soundFontButton.hidden = true;
    soundFontMenu.hidden = true;
    requireElement<HTMLElement>(".transport").dataset.soundfontMenu = "off";
  }
  updateViewMode();
  updateTrackRail();
  renderTrackList();
}

function bindApplication(): void {
  const resizeObserver = new ResizeObserver(() => {
    updateCanvasSize();
    renderCanvas();
    paintAudioCovers();
  });
  resizeObserver.observe(canvasScroll);
  disposers.push(() => resizeObserver.disconnect());

  requireElement<HTMLButtonElement>("#go-start").addEventListener("click", () => {
    seekToStart();
  });
  requireElement<HTMLButtonElement>("#stop").addEventListener("click", stop);
  playButton.addEventListener("click", () => void togglePlayback());
  followPlayheadButton.addEventListener("click", toggleFollowPlayhead);
  trackRailToggle.addEventListener("click", () => {
    trackRailCollapsed = !trackRailCollapsed;
    updateTrackRail();
    persistWebviewState();
  });
  scrubber.addEventListener("input", () => {
    syncRangeFill(scrubber);
    const targetTime = Number(scrubber.value);
    const nextView = centerViewWindow(
      targetTime,
      viewStart,
      viewEnd,
      midiDocument.duration
    );
    viewStart = nextView.start;
    viewEnd = nextView.end;
    seekTo(targetTime);
  });
  soundFontButton.addEventListener("click", toggleSoundFontMenu);
  settingsButton.addEventListener("click", toggleSettingsPanel);
  settingsReset.addEventListener("click", resetDisplaySettings);
  headingSetting.addEventListener("input", () => {
    visitorHeadingHeight = Number(headingSetting.value);
    applyBarHeightChange();
  });
  transportSetting.addEventListener("input", () => {
    visitorTransportHeight = Number(transportSetting.value);
    applyBarHeightChange();
  });
  trackHeightSetting.addEventListener("input", () => {
    setTrackHeight(Number(trackHeightSetting.value));
  });
  rowHeightSetting.addEventListener("input", () => {
    setRowHeight(Number(rowHeightSetting.value));
  });
  pianoRollModeButton.addEventListener("click", () => {
    setViewMode("piano-roll");
  });
  arrangementModeButton.addEventListener("click", () => {
    setViewMode("arrangement");
  });
  viewHeightSlider.addEventListener("input", () => {
    setViewHeight(Number(viewHeightSlider.value));
  });
  exportButton.addEventListener("click", requestAudioExport);
  defaultSoundFontOption.addEventListener("click", () => {
    closeSoundFontMenu();
    if (soundFontIsCustom) {
      host.requestSoundFont?.("default");
    }
  });
  customSoundFontOption.addEventListener("click", () => {
    closeSoundFontMenu();
    host.requestSoundFont?.("custom");
  });
  requireElement<HTMLButtonElement>("#zoom-in").addEventListener("click", () => {
    zoomView(0.5);
  });
  requireElement<HTMLButtonElement>("#zoom-out").addEventListener("click", () => {
    zoomView(2);
  });
  requireElement<HTMLButtonElement>("#fit-view").addEventListener("click", () => {
    viewStart = 0;
    viewEnd = midiDocument.duration;
    renderCanvas();
  });
  updateFollowPlayheadButton();

  // Left click seeks and a left drag scrubs; a right drag pans the view.
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button === 2 && event.pointerType !== "touch") {
      event.preventDefault();
      startCanvasDrag(event, "pan");
      return;
    }
    if (event.button !== 0) {
      return;
    }
    const bounds = canvas.getBoundingClientRect();
    const keyboardWidth = viewMode === "piano-roll" ? pianoKeyboardWidth : 0;
    const headerHeight = getCanvasHeaderHeight();
    const clickedTime = timeAtCanvasX(event.clientX);
    const canvasY = event.clientY - bounds.top;
    const gridHeight = Math.max(1, bounds.height - headerHeight);
    const rowHeight = gridHeight / Math.max(1, maxPitch - minPitch + 1);
    const clickedMidi =
      viewMode === "piano-roll" &&
      event.clientX - bounds.left >= keyboardWidth && canvasY >= headerHeight
        ? clamp(
            maxPitch - Math.floor((canvasY - headerHeight) / rowHeight),
            minPitch,
            maxPitch
          )
        : undefined;
    const target = resolvePianoRollSeek(
      tracksWithAudibility(),
      clickedTime,
      clickedMidi
    );
    seekTo(target.displayTime, target.engineTime);
    // Touch keeps its native scrolling; mouse and pen can drag the playhead.
    if (event.pointerType !== "touch") {
      startCanvasDrag(event, "scrub");
    }
  });
  canvas.addEventListener("pointermove", moveCanvasDrag);
  canvas.addEventListener("pointerup", endCanvasDrag);
  canvas.addEventListener("pointercancel", endCanvasDrag);
  canvas.addEventListener("lostpointercapture", endCanvasDrag);
  canvas.addEventListener(
    "wheel",
    (event) => {
      // Ctrl/Cmd + Shift scales the track (or pitch row) height, like the slider.
      if ((event.ctrlKey || event.metaKey) && event.shiftKey) {
        event.preventDefault();
        scaleViewHeightByWheel(event);
        return;
      }
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const bounds = canvas.getBoundingClientRect();
        const keyboardWidth = viewMode === "piano-roll" ? pianoKeyboardWidth : 0;
        const anchorRatio = clamp(
          (event.clientX - bounds.left - keyboardWidth) /
            Math.max(1, bounds.width - keyboardWidth),
          0,
          1
        );
        const anchorTime =
          viewStart + anchorRatio * (viewEnd - viewStart);
        zoomView(
          Math.exp(event.deltaY * 0.006),
          anchorTime,
          anchorRatio
        );
        return;
      }

      const panDelta =
        Math.abs(event.deltaX) > 0.5
          ? event.deltaX
          : event.shiftKey
            ? event.deltaY
            : 0;
      if (panDelta === 0) {
        return;
      }
      event.preventDefault();
      const nextView = panViewWindow(
        (panDelta / 600) * (viewEnd - viewStart),
        viewStart,
        viewEnd,
        midiDocument.duration
      );
      viewStart = nextView.start;
      viewEnd = nextView.end;
      renderCanvas();
    },
    { passive: false }
  );
  let syncingScroll = false;
  const trackList = requireElement<HTMLDivElement>("#track-list");
  trackList.addEventListener("change", handleTrackPresetChange);
  trackList.addEventListener("scroll", () => {
    if (viewMode !== "arrangement" || syncingScroll) {
      return;
    }
    syncingScroll = true;
    canvasScroll.scrollTop = trackList.scrollTop;
    syncingScroll = false;
  });
  canvasScroll.addEventListener("scroll", () => {
    if (viewMode !== "arrangement" || syncingScroll) {
      return;
    }
    syncingScroll = true;
    trackList.scrollTop = canvasScroll.scrollTop;
    syncingScroll = false;
  });
  canvas.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      seekTo(
        playback.currentTime +
          (event.key === "ArrowLeft" ? -1 : 1) *
            (event.shiftKey ? 5 : 0.1)
      );
    }
  });
  listen(config.keyboardTarget, "keydown", (rawEvent) => {
    const event = rawEvent as KeyboardEvent;
    const eventTarget = event.composedPath()[0];
    if (event.key === "Escape" && !soundFontMenu.hidden) {
      event.preventDefault();
      closeSoundFontMenu();
      soundFontButton.focus();
      return;
    }
    if (event.key === "Escape" && !settingsPanel.hidden) {
      event.preventDefault();
      closeSettingsPanel();
      settingsButton.focus();
      return;
    }
    if (
      !soundFontMenu.hidden &&
      (event.key === "ArrowDown" || event.key === "ArrowUp")
    ) {
      event.preventDefault();
      const onDefault = eventTarget === defaultSoundFontOption;
      (onDefault ? customSoundFontOption : defaultSoundFontOption).focus();
      return;
    }
    if (
      event.code === "Space" &&
      !(eventTarget instanceof HTMLButtonElement) &&
      !(eventTarget instanceof HTMLInputElement) &&
      !(eventTarget instanceof HTMLSelectElement)
    ) {
      event.preventDefault();
      void togglePlayback();
    }
  });
  listen(config.pointerTarget, "pointerdown", (event) => {
    const target = event.composedPath()[0];
    if (
      target instanceof Node &&
      !soundFontMenu.hidden &&
      !soundFontMenu.contains(target) &&
      !soundFontButton.contains(target)
    ) {
      closeSoundFontMenu();
    }
    if (
      target instanceof Node &&
      !settingsPanel.hidden &&
      !settingsPanel.contains(target) &&
      !settingsButton.contains(target)
    ) {
      closeSettingsPanel();
    }
  });
}

function listen(
  target: EventTarget,
  type: string,
  handler: (event: Event) => void
): void {
  target.addEventListener(type, handler);
  disposers.push(() => target.removeEventListener(type, handler));
}

function trackLaneOrder() {
  return getArrangementTrackOrder(tracks.length, audioTracks.map(track => track.beforeMidiTrack));
}

function trackLaneIndex(kind: "audio" | "midi", index: number): number {
  return trackLaneOrder().findIndex(lane => lane.kind === kind && lane.index === index);
}

function renderTrackList(): void {
  const list = requireElement<HTMLDivElement>("#track-list");
  const previousScrollTop = list.scrollTop;
  const anyTrackSoloed = anyTrackSoloedAnywhere();
  list.innerHTML = trackLaneOrder().map(({ kind, index }) => {
      if (kind === "audio") return renderAudioTrackRow(audioTracks[index]!, index, anyTrackSoloed);
      const track = tracks[index]!;
      const displayFamily = resolveInstrumentFamily(
        track.instrumentFamily,
        track.isDrums,
        track.name,
        track.notes.length > 0
      );
      return `
        <div
          class="track-row track-family-${getInstrumentFamilyClass(
            displayFamily,
            track.isDrums
          )}"
          data-track-id="${escapeHtml(track.id)}"
          data-empty="${track.notes.length === 0}"
          data-enabled="${isTrackAudible(track, anyTrackSoloed)}"
          data-muted="${!track.enabled}"
          data-solo="${track.solo}"
        >
          <span class="track-tile" title="${escapeHtml(track.name)}">${getInstrumentIconSvg(
            getInstrumentThumbnailIndex(displayFamily, track.isDrums)
          )}</span>
          <span class="track-name" title="${escapeHtml(track.name)}">${escapeHtml(track.name)}</span>
          ${renderTrackMixButtons(track, track.name)}
          <span class="track-copy">
            ${renderTrackMeta(track, index)}
          </span>
          ${renderTrackVolume(track, index)}
        </div>
      `;
    })
    .join("");
  list.scrollTop = previousScrollTop;
  list
    .querySelectorAll<HTMLInputElement>('input[type="range"]')
    .forEach(syncRangeFill);
  paintAudioCovers();

  list.querySelectorAll<HTMLButtonElement>(".track-mute").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest<HTMLElement>(".track-row");
      const track = findAnyTrack(row?.dataset.trackId);
      if (!track) {
        return;
      }
      const previousAudibleTrackIds = getAudibleMidiTrackIds();
      toggleTrackMute(track);
      applyTrackAudibilityChange(previousAudibleTrackIds);
    });
  });

  list.querySelectorAll<HTMLButtonElement>(".track-solo").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest<HTMLElement>(".track-row");
      const track = findAnyTrack(row?.dataset.trackId);
      if (!track) {
        return;
      }
      const previousAudibleTrackIds = getAudibleMidiTrackIds();
      toggleTrackSolo(track);
      applyTrackAudibilityChange(previousAudibleTrackIds);
    });
  });

  list.querySelectorAll<HTMLInputElement>(".track-volume-slider").forEach((slider) => {
    slider.addEventListener("input", () => {
      const row = slider.closest<HTMLElement>(".track-row");
      const trackId = row?.dataset.trackId ?? "";
      const audioTrack = audioTracks.find((candidate) => candidate.id === trackId);
      if (audioTrack) {
        audioTrack.gain = clamp(Number(slider.value) / 100, 0, 1);
        syncRangeFill(slider);
        const value = row?.querySelector<HTMLElement>(".track-volume-value");
        if (value) {
          value.textContent = String(Math.round(audioTrack.gain * 100));
        }
        slider.setAttribute("aria-valuetext", describeTrackVolume(audioTrack.gain));
        applyAudioTrackStates();
        return;
      }
      const changed = updateTrackGain(
        tracks,
        trackId,
        Number(slider.value) / 100
      );
      const track = tracks.find((candidate) => candidate.id === trackId);
      if (!track || !changed) {
        return;
      }
      const index = tracks.indexOf(track);
      updateTrackVolumeControl(index);
      applyTrackGainState(track);
      persistWebviewState();
    });
  });
}

function handleTrackPresetChange(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLSelectElement)) {
    return;
  }
  const index = Number(target.dataset.trackPreset);
  const track = tracks[index];
  if (!track || !Number.isInteger(index)) {
    return;
  }

  if (target.value === "original") {
    track.presetOverride = null;
    track.presetFallback = false;
    track.resolvedPreset = track.instrument;
    showStatus(`${track.name} now follows the MIDI's original sound.`);
  } else {
    const preset = findPresetByKey(
      getAvailableSoundFontPresets(),
      target.value
    );
    if (!preset) {
      renderTrackList();
      showStatus("That preset is not available in the active SoundFont.");
      return;
    }
    track.presetOverride = copyPreset(preset);
    track.presetFallback = false;
    track.resolvedPreset = preset.name;
    showStatus(`${track.name} now plays ${preset.name}.`);
  }

  renderTrackList();
  persistWebviewState();
  if (sequencer) {
    queueSequenceRebuild();
  }
  window.setTimeout(hideStatus, 2200);
}

function applyTrackAudibilityChange(
  previousAudibleTrackIds: ReadonlySet<string>
): void {
  renderTrackList();
  renderCanvas();
  persistWebviewState();
  applyAudioTrackStates();
  const audibleTrackIds = getAudibleMidiTrackIds();
  if (audibleTrackIds.size === 0) {
    synthesizer?.stopAll(true);
    applyAllTrackGainStates();
    return;
  }
  if (sequencer && !haveSameTrackIds(previousAudibleTrackIds, audibleTrackIds)) {
    queueSequenceRebuild();
  } else {
    applyAllTrackGainStates();
  }
}

function loadSoundFont(uri: string, label: string): Promise<boolean> {
  const generation = ++engineGeneration;
  idleAudioEngines.cancel(idleEngineKey);
  engineLoading = true;
  setSoundFontState("loading", `Loading ${label}…`);
  const pending = engineLoadQueue.then(async () => {
    if (destroyed || generation !== engineGeneration) return false;
    return buildSoundFontEngine(uri, label, generation);
  });
  engineLoadQueue = pending;
  void pending.finally(() => {
    if (generation === engineGeneration) {
      engineLoading = false;
      retireIdleEngine();
    }
  });
  return pending;
}

/**
 * Registers the synth processor on `context`. Plain-HTTP pages have no
 * AudioWorklet, so there the processor runs on the main thread instead and
 * the returned config routes WorkletSynthesizer to that stand-in node.
 */
async function prepareSynthWorklet(
  context: BaseAudioContext,
  fallbackNodes?: FallbackWorkletNode[]
): Promise<{ audioNodeCreators: { worklet: WorkletNodeCreator } } | undefined> {
  if (!needsWorkletFallback(context)) {
    await context.audioWorklet.addModule(workletUri);
    return undefined;
  }
  return {
    audioNodeCreators: {
      worklet: await createFallbackWorkletCreator(workletUri, context, fallbackNodes)
    }
  };
}

async function buildSoundFontEngine(uri: string, label: string, generation: number): Promise<boolean> {
  const stale = () => destroyed || generation !== engineGeneration;
  setSoundFontState("loading", `Loading ${label}…`);

  try {
    const onProgress: DownloadProgress = (received, total) => {
      if (stale()) return;
      const size = (received / 1024 / 1024).toFixed(1);
      const progress = total
        ? `${Math.min(100, Math.floor(received / total * 100))}% · ${size} / ${(total / 1024 / 1024).toFixed(1)} MB`
        : `${size} MB`;
      setSoundFontState("loading", `Downloading ${label}… ${progress}`);
    };
    const soundBank = host.fetchSoundBank
      ? await host.fetchSoundBank(uri, onProgress)
      : await downloadBuffer(uri, onProgress);
    if (stale()) return false;
    setSoundFontState("loading", `Initializing ${label}…`);

    const previousEngineTime =
      playback.playing && sequencer && !sequencer.paused
        ? sequencer.currentHighResolutionTime
        : undefined;
    playback.requestPause(previousEngineTime, midiDocument.duration);
    releaseEngine();
    loadedSoundBank = soundBank.slice(0);

    audioContext = new AudioContext();
    const synthConfig = await prepareSynthWorklet(audioContext);
    if (stale()) { releaseEngine(); return false; }
    synthesizer = new WorkletSynthesizer(audioContext, synthConfig);
    synthesizer.connect(audioContext.destination);
    await synthesizer.isReady;
    if (stale()) { releaseEngine(); return false; }
    await synthesizer.soundBankManager.addSoundBank(soundBank, "main");
    if (stale()) { releaseEngine(); return false; }
    sequencer = new Sequencer(synthesizer, {
      skipToFirstNoteOn: false,
      initialPlaybackRate: 1
    });
    sequencer.eventHandler.addEvent("songEnded", "viewer-ended", () => {
      if (playback.rebuilding) {
        return;
      }
      playback.seek(
        midiDocument.duration,
        midiDocument.duration,
        midiDocument.duration
      );
      playback.finish();
      syncAudioTracks();
      retireIdleEngine();
      updateTransportButtons();
      updateReadouts();
    });
    sequencer.eventHandler.addEvent("midiError", "viewer-error", (error) => {
      showStatus(
        `This MIDI could not be played: ${error.message || "the sequence is not supported."}`
      );
    });
    synthesizer.eventHandler.addEvent(
      "programChange",
      "viewer-program-change",
      ({ channel }) => {
        refreshResolvedPreset(channel);
      }
    );
    await rebuildSequence(false);
    if (stale()) { releaseEngine(); return false; }
    refreshResolvedPresets();
    applyAllTrackGainStates();
    setSoundFontState("ready", `${label} is ready.`);
    renderTrackList();
    window.setTimeout(hideStatus, 1800);
    return true;
  } catch (error) {
    releaseEngine();
    if (stale()) return false;
    const message =
      error instanceof Error ? error.message : "The SoundFont could not be loaded.";
    setSoundFontState(
      "error",
      host.requestSoundFont ? `${message} Choose another SF2, SF3, or DLS file.` : message
    );
    return false;
  }
}

function refreshResolvedPresets(): void {
  const channels = new Set(
    tracks
      .map((track) => track.playbackChannelIndex)
      .filter((channel): channel is number => channel !== undefined)
  );
  for (const channel of channels) {
    refreshResolvedPreset(channel, false);
  }
  updateTrackMetaElements();
}

function refreshResolvedPreset(
  channel: number,
  render = true
): void {
  if (!synthesizer) {
    return;
  }
  const requested = synthesizer.midiChannels[channel]?.patch;
  if (!requested) {
    return;
  }
  const resolution = resolvePreset(
    synthesizer.presetList,
    requested,
    synthesizer.midiParameters.system
  );
  for (const track of tracks) {
    if (track.playbackChannelIndex !== channel) {
      continue;
    }
    track.resolvedPreset = resolution?.name;
    track.presetFallback = resolution?.fallback ?? false;
  }
  if (render) {
    updateTrackMetaElements(channel);
  }
}

function updateTrackMetaElements(channel?: number): void {
  tracks.forEach((track, index) => {
    if (
      channel !== undefined &&
      track.playbackChannelIndex !== channel
    ) {
      return;
    }
    const current = app.querySelector<HTMLElement>(
      `[data-track-meta="${index}"]`
    );
    if (current) {
      current.outerHTML = renderTrackMeta(track, index);
    }
  });
}

function renderTrackMeta(track: TrackModel, index: number): string {
  if (track.sourceChannel === undefined || track.notes.length === 0) {
    return `<span class="track-meta" data-track-meta="${index}">No notes</span>`;
  }
  const presets = getAvailableSoundFontPresets().filter(
    (preset) =>
      (preset.isDrum ?? preset.isGMGSDrum) === track.isDrums &&
      (track.isDrums ||
        getGMProgramFamily(preset.program, false) === track.instrumentFamily)
  );
  const selection = track.presetOverride;
  const selectedKey = selection ? presetKey(selection) : "original";
  // Until the SoundFont loads (on first play by default) its presets are unknown,
  // so a chosen preset is shown as chosen rather than flagged unavailable.
  const presetsKnown = Boolean(synthesizer);
  const selectionAvailable =
    !selection || !presetsKnown || Boolean(findPresetByKey(presets, selectedKey));
  const fallbackWarning =
    track.presetFallback && track.resolvedPreset
      ? `Requested ${selection?.name ?? track.instrument}, but this SoundFont is playing ${track.resolvedPreset}.`
      : "";
  const unavailableWarning =
    selection && !selectionAvailable
      ? `${selection.name} is unavailable in this SoundFont.`
      : "";
  const warning = fallbackWarning || unavailableWarning;
  const title =
    warning ||
    `Sound: ${selection?.name ?? track.instrument}. MIDI original: ${track.instrument}.`;

  return `
    <label
      class="track-preset-control${warning ? " track-meta-warning" : ""}"
      data-track-meta="${index}"
      title="${escapeHtml(title)}"
    >
      <span class="visually-hidden">Playback sound for ${escapeHtml(track.name)}</span>
      <select
        class="track-preset-select"
        data-track-preset="${index}"
        aria-label="Playback sound for ${escapeHtml(track.name)}"
        ${presets.length === 0 ? "disabled" : ""}
      >
        <option value="original"${selectedKey === "original" ? " selected" : ""}>MIDI · ${escapeHtml(track.instrument)}</option>
        ${selection && !presetsKnown ? `<option value="${escapeHtml(selectedKey)}" selected>SoundFont · ${escapeHtml(selection.name)}</option>` : ""}
        ${selection && !selectionAvailable ? `<option value="${escapeHtml(selectedKey)}" selected>Unavailable · ${escapeHtml(selection.name)}</option>` : ""}
        ${renderPresetGroup("SoundFont presets", presets, selectedKey)}
      </select>
    </label>
  `;
}

function renderPresetGroup(
  label: string,
  presets: readonly SoundFontPreset[],
  selectedKey: string
): string {
  if (presets.length === 0) {
    return "";
  }
  return `
    <optgroup label="${escapeHtml(label)}">
      ${presets
        .map((preset) => {
          const key = presetKey(preset);
          const isSelected = key === selectedKey;
          return `<option value="${escapeHtml(key)}"${isSelected ? " selected" : ""}>${escapeHtml(preset.name)}</option>`;
        })
        .join("")}
    </optgroup>
  `;
}

function getAvailableSoundFontPresets(): SoundFontPreset[] {
  if (!synthesizer) {
    return [];
  }
  const unique = new Map<string, SoundFontPreset>();
  for (const preset of synthesizer.presetList) {
    const copy = copyPreset(preset);
    unique.set(presetKey(copy), copy);
  }
  return [...unique.values()].sort(
    (left, right) =>
      left.program - right.program ||
      left.bankMSB - right.bankMSB ||
      left.bankLSB - right.bankLSB ||
      left.name.localeCompare(right.name)
  );
}

function copyPreset(preset: SoundFontPreset): SoundFontPreset {
  return {
    bankMSB: preset.bankMSB,
    bankLSB: preset.bankLSB,
    program: preset.program,
    isGMGSDrum: preset.isGMGSDrum,
    isDrum: preset.isDrum,
    name: preset.name
  };
}

function getTrackPatchOverrides(): ReadonlyMap<string, TrackPresetSelection> {
  return new Map(
    tracks.flatMap((track) =>
      track.presetOverride ? [[track.id, track.presetOverride]] : []
    )
  );
}

function renderTrackVolume(track: TrackModel, index: number): string {
  if (track.playbackChannelIndex === undefined) {
    return "";
  }
  const percent = Math.round(track.gain * 100);
  const volumeDescription = describeTrackVolume(track.gain);
  return `
    <label
      class="track-volume"
      data-boosted="${track.gain > 1}"
      title="Track volume: ${volumeDescription}"
    >
      <input
        class="track-volume-slider range-input"
        data-track-volume="${index}"
        type="range"
        min="0"
        max="${MAX_TRACK_GAIN * 100}"
        step="1"
        value="${percent}"
        aria-label="${escapeHtml(track.name)} volume"
        aria-valuetext="${volumeDescription}"
      >
      <span class="track-volume-value" data-track-volume-value="${index}" aria-hidden="true">${percent}</span>
    </label>
  `;
}

function renderTrackMixButtons(
  track: { enabled: boolean; solo: boolean },
  label: string
): string {
  const name = escapeHtml(label);
  return `
    <span class="track-mix-buttons" role="group" aria-label="${name} playback controls">
      <button
        class="track-mix-button track-mute"
        type="button"
        aria-pressed="${!track.enabled}"
        aria-label="${track.enabled ? "Mute" : "Unmute"} ${name}"
        title="${track.enabled ? "Mute" : "Unmute"} ${name}"
      >M</button>
      <button
        class="track-mix-button track-solo"
        type="button"
        aria-pressed="${track.solo}"
        aria-label="${track.solo ? "Unsolo" : "Solo"} ${name}"
        title="${track.solo ? "Unsolo" : "Solo"} ${name}"
      >S</button>
    </span>
  `;
}

/** Range inputs draw their filled part from --fill, which CSS cannot derive itself. */
function syncRangeFill(input: HTMLInputElement): void {
  const min = Number(input.min) || 0;
  const max = Number(input.max) || 100;
  const value = Number(input.value);
  const ratio = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;
  input.style.setProperty("--fill", `${(ratio * 100).toFixed(2)}%`);
}

function updateTrackVolumeControl(index: number): void {
  const track = tracks[index];
  if (!track) {
    return;
  }
  const percent = Math.round(track.gain * 100);
  const volumeDescription = describeTrackVolume(track.gain);
  const slider = app.querySelector<HTMLInputElement>(
    `[data-track-volume="${index}"]`
  );
  const value = app.querySelector<HTMLElement>(
    `[data-track-volume-value="${index}"]`
  );
  if (slider) {
    slider.value = String(percent);
    syncRangeFill(slider);
    slider.setAttribute("aria-valuetext", volumeDescription);
    slider.parentElement?.setAttribute(
      "title",
      `Track volume: ${volumeDescription}`
    );
    slider.parentElement?.setAttribute(
      "data-boosted",
      String(track.gain > 1)
    );
  }
  if (value) {
    value.textContent = String(percent);
  }
}

function describeTrackVolume(gain: number): string {
  const percent = Math.round(gain * 100);
  if (gain <= 1) {
    return `${percent} percent`;
  }
  const decibels = 20 * Math.log10(gain);
  return `${percent} percent, plus ${decibels.toFixed(1)} decibels`;
}

async function rebuildSequence(resumePreviousState = true): Promise<void> {
  if (!sequencer || !synthesizer) {
    return;
  }
  beginSequenceRebuild(resumePreviousState);
  if (!resumePreviousState) {
    playback.requestPause(undefined, midiDocument.duration);
  }
  try {
    await replacePlaybackSequence();
  } finally {
    await finishSequenceRebuild();
  }
}

async function replacePlaybackSequence(): Promise<void> {
  if (!sequencer) {
    return;
  }
  const activeSequencer = sequencer;
  const enabledTrackIds = getEngineMidiTrackIds();
  const binary = buildPlaybackMidi(
    midiDocument.original,
    midiDocument.tracks,
    enabledTrackIds,
    {
      patchOverrides: getTrackPatchOverrides()
    }
  );

  await new Promise<void>((resolve) => {
    const eventId = `viewer-rebuild-${Date.now()}-${Math.random()}`;
    const complete = () => {
      activeSequencer.eventHandler.removeEvent("songChange", eventId);
      pendingSequenceLoads.delete(complete);
      resolve();
    };
    pendingSequenceLoads.add(complete);
    activeSequencer.eventHandler.addEvent(
      "songChange",
      eventId,
      complete
    );
    activeSequencer.loadNewSongList([{ binary, fileName }]);
  });

  applyAllTrackGainStates();
}

function beginSequenceRebuild(resumePreviousState = true): void {
  idleAudioEngines.cancel(idleEngineKey);
  const observedEngineTime =
    resumePreviousState && playback.playing && sequencer && !sequencer.paused
      ? sequencer.currentHighResolutionTime
      : undefined;
  const firstRebuild = playback.beginRebuild(
    observedEngineTime,
    midiDocument.duration
  );
  if (firstRebuild) {
    sequencer?.pause();
    synthesizer?.stopAll(true);
  }
  updateTransportButtons();
}

async function finishSequenceRebuild(): Promise<void> {
  if (!playback.completeRebuild()) {
    updateTransportButtons();
    retireIdleEngine();
    return;
  }
  const activeSequencer = sequencer;
  const activeAudioContext = audioContext;
  if (!activeSequencer || !activeAudioContext) {
    return;
  }
  await activeAudioContext.resume();
  if (playback.rebuilding || !playback.playing || sequencer !== activeSequencer) {
    updateTransportButtons();
    return;
  }
  resumeTransport(activeSequencer, playback.pendingEngineTime, true);
  playback.markEngineResumed();
  chaseActiveNotes(playback.currentTime);
  updateTransportButtons();
}

function applyTrackGainState(track: TrackModel): void {
  if (!synthesizer || track.playbackChannelIndex === undefined) {
    return;
  }
  synthesizer.midiChannels[track.playbackChannelIndex]?.setSystemParameter(
    "gain",
    getAudibleMidiTrackIds().size === 0 ? 0 : track.gain
  );
}

function applyAllTrackGainStates(): void {
  for (const track of tracks) {
    applyTrackGainState(track);
  }
}

function queueSequenceRebuild(): void {
  beginSequenceRebuild();
  rebuildQueue = rebuildQueue
    .then(async () => {
      try {
        await replacePlaybackSequence();
      } finally {
        await finishSequenceRebuild();
      }
    })
    .catch((error: unknown) => {
      const message =
        error instanceof Error
          ? error.message
          : "The track Mute and Solo states could not be applied.";
      showStatus(`Track playback could not be updated: ${message}`);
    });
}

async function togglePlayback(): Promise<void> {
  if (playback.playing) {
    pausePlayback();
    return;
  }
  await startPlayback();
}

async function startPlayback(): Promise<void> {
  const request = ++playRequest;
  startingPlayback++;
  idleAudioEngines.cancel(idleEngineKey);
  try {
    await startPlaybackRequest(request);
  } finally {
    startingPlayback--;
    retireIdleEngine();
  }
}

async function startPlaybackRequest(request: number): Promise<void> {
  if (!(await ensureSoundFontReady())) {
    return;
  }
  const activeSequencer = sequencer;
  const activeAudioContext = audioContext;
  if (!activeSequencer || !activeAudioContext) {
    return;
  }
  if (destroyed || request !== playRequest) return;
  if (playback.currentTime >= midiDocument.duration - 0.001) {
    seekToStart();
  }
  playback.requestPlay();
  updateTransportButtons();
  if (followPlayhead) {
    revealPlayhead();
  }
  if (playback.rebuilding) {
    return;
  }
  await activeAudioContext.resume();
  if (playback.rebuilding || !playback.playing || sequencer !== activeSequencer) {
    return;
  }
  const targetTime = clamp(playback.pendingEngineTime, 0, midiDocument.duration);
  const shouldChaseAfterResume = playback.engineSeekPending;
  resumeTransport(activeSequencer, targetTime, shouldChaseAfterResume);
  playback.markEngineResumed();
  if (shouldChaseAfterResume) {
    chaseActiveNotes(playback.currentTime);
  }
  updateTransportButtons();
}

async function ensureSoundFontReady(): Promise<boolean> {
  if (destroyed) return false;
  if ((soundFontState === "missing" || soundFontState === "error") && soundFontUri && !engineLoading) {
    soundFontLoadPromise = loadSoundFont(soundFontUri, soundFontLabel);
  }
  if (soundFontState === "loading" && soundFontLoadPromise) {
    showStatus(`Finishing ${soundFontLabel} setup…`);
    await soundFontLoadPromise;
  }
  if (
    soundFontState === "ready" &&
    sequencer &&
    audioContext &&
    synthesizer
  ) {
    return true;
  }
  // Keep the specific download/initialization error shown by the loader.
  if (soundFontState !== "error") {
    showStatus("The bundled SoundFont is still being prepared.");
  }
  return false;
}

async function requestAudioExport(): Promise<void> {
  if (!host.beginAudioExport) {
    return;
  }
  if (exportingAudio || destroyed) return;
  idleAudioEngines.cancel(idleEngineKey);
  setExportingAudio(true);
  if (!(await ensureSoundFontReady()) || destroyed) {
    setExportingAudio(false);
    return;
  }
  const audibleTrackIds = getAudibleMidiTrackIds();
  if (
    !tracks.some((track) => audibleTrackIds.has(track.id) && track.notes.length > 0) &&
    getAudibleAudioTracks().length === 0
  ) {
    setExportingAudio(false);
    showStatus("Unmute or solo at least one track before exporting audio.");
    return;
  }
  setExportingAudio(true);
  showStatus("Choose where to save the rendered WAV file.");
  let writer: AudioExportWriter | undefined;
  try {
    writer = await host.beginAudioExport(
      `${fileName.replace(/\.(mid|midi)$/i, "")}-mix`
    );
  } catch (error) {
    setExportingAudio(false);
    showStatus(error instanceof Error ? error.message : "Audio export failed.");
    return;
  }
  if (!writer) {
    setExportingAudio(false);
    return;
  }
  await renderAndWriteAudioExport(writer);
}

async function renderAndWriteAudioExport(writer: AudioExportWriter): Promise<void> {
  if (!loadedSoundBank || !synthesizer) {
    setExportingAudio(false);
    showStatus("The active SoundFont is not ready for export.");
    writer.abort("The active SoundFont is not ready for export.");
    return;
  }

  try {
    showStatus("Rendering the audible tracks to WAV…");
    const enabledTrackIds = getAudibleMidiTrackIds();
    const sampleRate = 44_100;
    const tailSeconds = 3;
    const audioLayers = getExportAudioLayers();
    const endSeconds = Math.max(
      midiDocument.duration + tailSeconds,
      ...audioLayers.map((layer) => layer.offset + layer.buffer.duration)
    );
    const offlineContext = new OfflineAudioContext(
      2,
      Math.ceil(endSeconds * sampleRate),
      sampleRate
    );
    for (const layer of audioLayers) {
      const source = offlineContext.createBufferSource();
      const gain = offlineContext.createGain();
      source.buffer = layer.buffer;
      gain.gain.value = layer.gain;
      source.connect(gain).connect(offlineContext.destination);
      source.start(Math.max(0, layer.offset), Math.max(0, -layer.offset));
    }
    let offlineSynthesizer: WorkletSynthesizer | undefined;
    if (enabledTrackIds.size > 0) {
      const playbackBinary = buildPlaybackMidi(
        midiDocument.original,
        midiDocument.tracks,
        enabledTrackIds,
        {
          patchOverrides: getTrackPatchOverrides()
        }
      );
      const exportMidi = BasicMIDI.fromArrayBuffer(
        playbackBinary.slice(0),
        fileName
      );
      const fallbackNodes: FallbackWorkletNode[] = [];
      const offlineConfig = await prepareSynthWorklet(offlineContext, fallbackNodes);
      const snapshot = await synthesizer.getSnapshot();
      offlineSynthesizer = new WorkletSynthesizer(offlineContext, offlineConfig);
      offlineSynthesizer.connect(offlineContext.destination);
      await offlineSynthesizer.startOfflineRender({
        midiSequence: exportMidi,
        snapshot,
        loopCount: 0,
        soundBankList: [
          {
            bankOffset: 0,
            soundBankBuffer: loadedSoundBank.slice(0)
          }
        ],
        sequencerOptions: {
          skipToFirstNoteOn: false,
          initialPlaybackRate: 1
        }
      });
      // Without AudioWorklet the offline graph cannot pull from the synth, so
      // render it by hand and mix it in as one more buffer layer.
      const fallbackNode = fallbackNodes[0];
      if (fallbackNode) {
        const synthBuffer = offlineContext.createBuffer(2, offlineContext.length, sampleRate);
        await fallbackNode.renderInto(synthBuffer, (fraction) => {
          showStatus(`Rendering the audible tracks to WAV… ${Math.round(fraction * 100)}%`);
        });
        const source = offlineContext.createBufferSource();
        source.buffer = synthBuffer;
        source.connect(offlineContext.destination);
        source.start(0);
      }
    }
    const rendered = await offlineContext.startRendering();
    offlineSynthesizer?.destroy();
    const wave = audioBufferToWav(rendered, { normalizeAudio: false });
    const waveBytes = new Uint8Array(await wave.arrayBuffer());
    const chunkSize = 256 * 1024;
    const totalChunks = Math.ceil(waveBytes.byteLength / chunkSize);

    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
      const start = chunkIndex * chunkSize;
      const chunk = waveBytes.subarray(
        start,
        Math.min(waveBytes.byteLength, start + chunkSize)
      );
      showStatus(
        `Writing WAV… ${Math.round(((chunkIndex + 1) / totalChunks) * 100)}%`
      );
      await writer.write(chunk);
    }
    const savedName = await writer.finish();
    setExportingAudio(false);
    showStatus(`${savedName ?? "WAV export"} is ready.`);
    window.setTimeout(hideStatus, 2600);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Audio export failed.";
    setExportingAudio(false);
    showStatus(`Audio export failed: ${message}`);
    writer.abort(`Audio export failed: ${message}`);
  }
}

function setExportingAudio(exporting: boolean): void {
  exportingAudio = exporting;
  if (!exporting) retireIdleEngine();
  exportButton.disabled = exporting;
  exportButton.setAttribute("aria-busy", String(exporting));
  exportButton.querySelector("span")!.textContent = exporting
    ? "Exporting…"
    : "Export WAV";
}

function pausePlayback(): void {
  playRequest++;
  if (!playback.playing) {
    retireIdleEngine();
    return;
  }
  const engineTime =
    !playback.rebuilding && sequencer && !sequencer.paused
      ? sequencer.currentHighResolutionTime
      : undefined;
  playback.requestPause(engineTime, midiDocument.duration);
  sequencer?.pause();
  synthesizer?.stopAll(false);
  syncAudioTracks();
  updateTransportButtons();
  retireIdleEngine();
}

function stop(): void {
  playRequest++;
  playback.requestPause(undefined, midiDocument.duration);
  sequencer?.pause();
  synthesizer?.stopAll(true);
  seekToStart();
  syncAudioTracks();
  updateTransportButtons();
  retireIdleEngine();
}

function seekToStart(): void {
  const nextView = resetViewWindowToStart(
    viewStart,
    viewEnd,
    midiDocument.duration
  );
  viewStart = nextView.start;
  viewEnd = nextView.end;
  seekTo(0);
}

function seekTo(time: number, engineTime = time): void {
  playback.seek(time, engineTime, midiDocument.duration);
  if (sequencer && !playback.rebuilding) {
    playback.engineSeekPending = seekTransport(
      sequencer,
      playback.pendingEngineTime
    );
    if (playback.playing && !sequencer.paused) {
      chaseActiveNotes(playback.currentTime);
    }
  } else {
    playback.engineSeekPending = true;
  }
  updateReadouts();
  renderCanvas();
}

function chaseActiveNotes(
  time: number,
  candidateTracks: TrackModel[] = tracks
): void {
  if (!synthesizer) {
    return;
  }
  const audibleCandidates = tracksWithAudibility(candidateTracks);
  for (const note of getActiveNotesAtTime(audibleCandidates, time)) {
    synthesizer.noteOn(note.channel, note.midi, note.velocity);
  }
}

function updateFrame(): void {
  animationFrame = 0;
  if (destroyed) return;
  if (playback.playing && sequencer && !sequencer.paused) {
    playback.updateFromEngine(
      sequencer.currentHighResolutionTime,
      midiDocument.duration
    );
    // A drag owns the view; following would slide it under the pointer.
    if (followPlayhead && !canvasDrag) {
      const nextView = followPlaybackView(
        playback.currentTime,
        viewStart,
        viewEnd,
        midiDocument.duration
      );
      viewStart = nextView.start;
      viewEnd = nextView.end;
    }
    updateReadouts();
    renderCanvas();
  }
  syncAudioTracks();
  if (playback.playing) animationFrame = requestAnimationFrame(updateFrame);
}

let reportedPlaying = false;

function updateTransportButtons(): void {
  if (destroyed) return;
  if (playback.playing && !animationFrame) {
    animationFrame = requestAnimationFrame(updateFrame);
  } else if (!playback.playing && animationFrame) {
    cancelAnimationFrame(animationFrame);
    animationFrame = 0;
  }
  const playing = playback.playing;
  if (playing !== reportedPlaying) {
    reportedPlaying = playing;
    host.onPlaybackChange?.(playing);
  }
  playIcon.toggleAttribute("hidden", playing);
  pauseIcon.toggleAttribute("hidden", !playing);
  playButton.setAttribute("aria-label", playing ? "Pause" : "Play");
  playButton.title = playing ? "Pause (Space)" : "Play (Space)";
}

function toggleFollowPlayhead(): void {
  followPlayhead = !followPlayhead;
  persistWebviewState();
  updateFollowPlayheadButton();
  if (followPlayhead && playback.playing) {
    revealPlayhead();
  }
}

function updateFollowPlayheadButton(): void {
  followPlayheadButton.setAttribute(
    "aria-pressed",
    String(followPlayhead)
  );
  followPlayheadButton.setAttribute(
    "aria-label",
    `Follow playhead, ${followPlayhead ? "on" : "off"}`
  );
  followPlayheadButton.title =
    "Keep playhead visible during playback";
  followPlayheadState.textContent = followPlayhead ? "On" : "Off";
}

function persistWebviewState(): void {
  const state = {
    presetDefaultsVersion: CURRENT_PRESET_DEFAULTS_VERSION,
    followPlayhead,
    viewMode,
    arrangementTrackHeight,
    arrangementTrackHeightManual:
      arrangementTrackHeightManual && !arrangementTrackHeightFromPage,
    pianoRollRowHeight,
    pianoRollRowHeightManual,
    headingHeight: visitorHeadingHeight,
    transportHeight: visitorTransportHeight,
    trackRailCollapsed,
    tracks: collectViewerTrackState(tracks)
  } satisfies PersistedViewerState;
  host.saveState?.(state);
}

/** The rail collapses to its column of instrument tiles; the canvas takes the rest. */
function updateTrackRail(): void {
  const label = trackRailCollapsed ? "Expand track list" : "Collapse track list";
  app.querySelector<HTMLElement>(".app-shell")?.setAttribute(
    "data-track-rail",
    trackRailHidden ? "hidden" : trackRailCollapsed ? "collapsed" : "open"
  );
  trackRailToggle.hidden = trackRailHidden;
  trackRailToggle.setAttribute("aria-expanded", String(!trackRailCollapsed));
  trackRailToggle.setAttribute("aria-label", label);
  trackRailToggle.title = label;
}

function setViewMode(nextMode: ViewerMode): void {
  if (viewMode === nextMode) {
    return;
  }
  viewMode = nextMode;
  updateViewMode();
  renderTrackList();
  updateCanvasSize();
  renderCanvas();
  persistWebviewState();
  host.persistViewMode?.(viewMode);
}

function updateViewMode(): void {
  const shell = app.querySelector<HTMLElement>(".app-shell");
  shell?.setAttribute("data-view-mode", viewMode);
  app.style.setProperty(
    "--arrangement-track-height",
    `${arrangementTrackHeight}px`
  );
  pianoRollModeButton.setAttribute(
    "aria-pressed",
    String(viewMode === "piano-roll")
  );
  arrangementModeButton.setAttribute(
    "aria-pressed",
    String(viewMode === "arrangement")
  );
  verticalScaleControl.title =
    viewMode === "arrangement" ? "Track height" : "Piano roll row height";
  viewHeightSlider.min = String(
    viewMode === "arrangement" ? 52 : MIN_PIANO_ROLL_ROW_HEIGHT
  );
  viewHeightSlider.max = String(
    viewMode === "arrangement" ? 180 : MAX_PIANO_ROLL_ROW_HEIGHT
  );
  viewHeightSlider.step = viewMode === "arrangement" ? "4" : "1";
  viewHeightSlider.value = String(
    viewMode === "arrangement"
      ? arrangementTrackHeight
      : pianoRollRowHeight
  );
  syncRangeFill(viewHeightSlider);
  viewHeightSlider.setAttribute(
    "aria-label",
    viewMode === "arrangement"
      ? "Arrangement track height"
      : "Piano roll row height"
  );
  canvas.setAttribute(
    "aria-label",
    viewMode === "arrangement"
      ? "MIDI track arrangement. Click to seek."
      : "Multi-track MIDI piano roll. Click a note to restart it, or click empty space to seek."
  );
  if (viewMode === "piano-roll") {
    canvasScroll.scrollTop = 0;
  }
}

function updateCanvasSize(): void {
  if (!canvas || !canvasScroll) {
    return;
  }
  // Fitting rows show every pitch without scrolling; the canvas stretches the
  // floored height to the exact fit.
  if (!pianoRollRowHeightManual && canvasScroll.clientHeight > 0) {
    pianoRollRowHeight = clamp(
      Math.floor(
        (canvasScroll.clientHeight - getCanvasHeaderHeight()) /
          Math.max(1, maxPitch - minPitch + 1)
      ),
      MIN_PIANO_ROLL_ROW_HEIGHT,
      MAX_PIANO_ROLL_ROW_HEIGHT
    );
    if (viewMode === "piano-roll") {
      viewHeightSlider.value = String(pianoRollRowHeight);
      syncRangeFill(viewHeightSlider);
    }
  }
  if (viewMode === "arrangement") {
    if (!arrangementTrackHeightManual && canvasScroll.clientHeight > 0) {
      const count = Math.max(1, tracks.length + audioTracks.length);
      arrangementTrackHeight = clamp(
        Math.floor((canvasScroll.clientHeight - getCanvasHeaderHeight()) / count),
        52,
        DEFAULT_ARRANGEMENT_TRACK_HEIGHT
      );
      app.style.setProperty("--arrangement-track-height", `${arrangementTrackHeight}px`);
      viewHeightSlider.value = String(arrangementTrackHeight);
      syncRangeFill(viewHeightSlider);
    }
    canvas.style.height = `${getArrangementCanvasHeight(
      tracks.length + audioTracks.length,
      arrangementTrackHeight,
      getCanvasHeaderHeight(),
      canvasScroll.clientHeight
    )}px`;
  } else {
    canvas.style.height = `${getPianoRollCanvasHeight(
      Math.max(1, maxPitch - minPitch + 1),
      pianoRollRowHeight,
      getCanvasHeaderHeight(),
      canvasScroll.clientHeight
    )}px`;
  }
  // Sizes change here (tracks fitting the player, the narrow heading), so the
  // panel follows.
  syncSettingsPanel();
}

/** The ruler is as tall as the rail's heading in both views, so the view tools fit on it. */
function getCanvasHeaderHeight(): number {
  return (
    app
      .querySelector<HTMLElement>(".section-heading")
      ?.getBoundingClientRect().height ?? 39
  );
}

function revealPlayhead(): void {
  const nextView = followPlaybackView(
    playback.currentTime,
    viewStart,
    viewEnd,
    midiDocument.duration
  );
  viewStart = nextView.start;
  viewEnd = nextView.end;
  renderCanvas();
}

function updateReadouts(): void {
  scrubber.value = String(playback.currentTime);
  syncRangeFill(scrubber);
  timeReadout.textContent = formatTime(playback.currentTime);
  positionReadout.textContent = formatMusicalPosition(playback.currentTime);
}

function zoomView(
  factor: number,
  anchorTime = playback.currentTime,
  anchorRatio?: number
): void {
  const duration = midiDocument.duration;
  const currentWindow = viewEnd - viewStart;
  const resolvedRatio =
    anchorRatio ??
    (anchorTime >= viewStart && anchorTime <= viewEnd && currentWindow > 0
      ? (anchorTime - viewStart) / currentWindow
      : 0.5);
  const nextView = zoomViewWindow(
    anchorTime,
    resolvedRatio,
    factor,
    viewStart,
    viewEnd,
    duration
  );
  viewStart = nextView.start;
  viewEnd = nextView.end;
  renderCanvas();
}

function updatePitchRange(): void {
  const range = getMidiPitchRange(tracks);
  minPitch = range.min;
  maxPitch = range.max;
}

function renderAll(): void {
  updateReadouts();
  updateCanvasSize();
  renderCanvas();
}

/** Paint again after something outside changed: the theme, the regions, the background. */
function repaint(): void {
  if (midiDocument && tracks.length > 0 && !destroyed) {
    renderCanvas();
  }
}

function renderCanvas(): void {
  if (!canvas || !midiDocument) {
    return;
  }
  const bounds = canvas.getBoundingClientRect();
  if (bounds.width <= 0 || bounds.height <= 0) {
    return;
  }
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(bounds.width * dpr);
  canvas.height = Math.round(bounds.height * dpr);
  const context = canvas.getContext("2d");
  if (!context) {
    return;
  }
  context.scale(dpr, dpr);

  const styles = getComputedStyle(app);
  const background = styles.getPropertyValue("--surface-base").trim();
  const raised = styles.getPropertyValue("--surface-raised").trim();
  const border = styles.getPropertyValue("--border").trim();
  const muted = styles.getPropertyValue("--text-muted").trim();
  const text = styles.getPropertyValue("--text").trim();
  const focus = styles.getPropertyValue("--focus").trim();
  const playhead = styles.getPropertyValue("--playhead").trim() || focus;
  const pianoKeyLight = styles.getPropertyValue("--piano-key-light").trim();
  const pianoKeyDark = styles.getPropertyValue("--piano-key-dark").trim();
  // Canvas labels are bar numbers and note names: set them in the numeric font.
  const interfaceFont =
    styles.getPropertyValue("--mono-font").trim() ||
    styles.getPropertyValue("--interface-font").trim() ||
    "monospace";
  // Canvas labels follow the player's type size, which shrinks on narrow players.
  // Container queries style .app-shell, not #app, so read it there.
  const shell = app.querySelector<HTMLElement>(".app-shell");
  canvasLabelSize =
    (shell && getComputedStyle(shell).getPropertyValue("--canvas-label-size").trim()) ||
    "10px";
  const width = bounds.width;
  const height = bounds.height;
  if (viewMode === "arrangement") {
    renderArrangementCanvas(context, {
      width,
      height,
      background,
      raised,
      border,
      muted,
      playhead,
      interfaceFont
    });
    return;
  }
  const headerHeight = getCanvasHeaderHeight();
  // Without the optional keyboard the grid runs from the left edge.
  const keyboardWidth = pianoKeyboardWidth;
  const gridWidth = Math.max(1, width - keyboardWidth);
  const gridHeight = Math.max(1, height - headerHeight);
  const pitchCount = Math.max(1, maxPitch - minPitch + 1);
  const rowHeight = gridHeight / pitchCount;
  const windowDuration = Math.max(0.001, viewEnd - viewStart);

  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.fillStyle = raised;
  context.fillRect(0, 0, width, headerHeight);

  const timeAxis = { x: keyboardWidth, width: gridWidth };
  const backgroundDrawn = drawPageBackground(context, timeAxis, headerHeight, height, height);

  // Short rows keep only the octave lines: a shade and a line per pitch would blur
  // into one gray block.
  const drawPitchRows = rowHeight >= 4;
  for (let pitch = minPitch; pitch <= maxPitch; pitch++) {
    const y = headerHeight + (maxPitch - pitch) * rowHeight;
    const pitchClass = pitch % 12;
    const black = [1, 3, 6, 8, 10].includes(pitchClass);
    if (keyboardWidth > 0) {
      context.fillStyle = pianoKeyLight;
      context.fillRect(0, y, keyboardWidth, Math.max(1, rowHeight - 0.5));
      if (black) {
        context.fillStyle = pianoKeyDark;
        context.fillRect(0, y, keyboardWidth * 0.62, Math.max(1, rowHeight - 0.5));
      }
    }
    // The shade is opaque, so it would hide the page's background.
    if (black && drawPitchRows && !backgroundDrawn) {
      context.fillStyle = raised;
      context.fillRect(keyboardWidth, y, gridWidth, rowHeight);
    }
    if (pitchClass !== 0 && !drawPitchRows) {
      continue;
    }
    context.strokeStyle = border;
    context.globalAlpha = pitchClass === 0 ? 0.9 : 0.24;
    context.beginPath();
    context.moveTo(keyboardWidth, y + (pitchClass === 0 ? rowHeight : 0));
    context.lineTo(width, y + (pitchClass === 0 ? rowHeight : 0));
    context.stroke();
    context.globalAlpha = 1;
  }
  if (keyboardWidth > 0) {
    context.strokeStyle = border;
    context.beginPath();
    context.moveTo(keyboardWidth - 0.5, headerHeight);
    context.lineTo(keyboardWidth - 0.5, height);
    context.stroke();
  }

  drawMusicalRuler(context, {
    xOrigin: keyboardWidth,
    contentWidth: gridWidth,
    height,
    headerHeight,
    border,
    muted,
    interfaceFont
  });

  context.save();
  context.beginPath();
  context.rect(keyboardWidth, headerHeight, gridWidth, gridHeight);
  context.clip();

  drawRegionTint(context, regions, timeAxis, headerHeight, height);
  const audibleTrackIds = getAudibleMidiTrackIds();
  // Muted tracks stay visible but dimmed, drawn first so audible notes sit on top.
  const drawOrder = [
    ...tracks.filter((track) => !audibleTrackIds.has(track.id)),
    ...tracks.filter((track) => audibleTrackIds.has(track.id))
  ];
  for (const track of drawOrder) {
    const alphaScale = audibleTrackIds.has(track.id) ? 1 : MUTED_NOTE_ALPHA;
    for (const note of track.notes) {
      const noteEnd = note.time + Math.max(note.duration, 0.004);
      if (noteEnd < viewStart || note.time > viewEnd) {
        continue;
      }
      const x =
        keyboardWidth +
        ((note.time - viewStart) / windowDuration) * gridWidth;
      const noteWidth = Math.max(
        1.5,
        (Math.max(note.duration, 0.004) / windowDuration) * gridWidth
      );
      // Centered on its row, so a note taller than a short row still marks its pitch.
      const noteHeight = Math.max(1.5, rowHeight * 0.72);
      const y =
        headerHeight +
        (maxPitch - note.midi + 0.5) * rowHeight -
        noteHeight / 2;
      const noteInset = Math.min(0.35, noteWidth * 0.12);
      const drawWidth = Math.max(1, noteWidth - noteInset * 2);
      const radius = Math.min(2.5, drawWidth / 2, noteHeight / 2);
      context.fillStyle = track.color;
      context.globalAlpha = (0.42 + note.velocity * 0.58) * alphaScale;
      context.beginPath();
      context.roundRect(x + noteInset, y, drawWidth, noteHeight, radius);
      context.fill();
      context.globalAlpha = 1;
    }
  }
  drawRegionFade(context, regions, timeAxis, headerHeight, height, background);
  context.restore();

  drawRegionLines(context, timeAxis, () => [{ start: headerHeight, end: height }]);
  drawRegionRuler(context, timeAxis, headerHeight);
  context.strokeStyle = border;
  context.globalAlpha = 0.9;
  context.beginPath();
  context.moveTo(0, headerHeight);
  context.lineTo(width, headerHeight);
  context.stroke();
  context.globalAlpha = 1;

  const playheadX =
    keyboardWidth +
    ((playback.currentTime - viewStart) / windowDuration) * gridWidth;
  if (playheadX >= keyboardWidth && playheadX <= width) {
    drawPlayhead(context, playheadX, headerHeight, height, playhead);
  }
}

/** Track height in Tracks, pitch row height in Roll: what the ↕ slider sets. */
function setViewHeight(value: number): void {
  if (viewMode === "arrangement") {
    setTrackHeight(value);
  } else {
    setRowHeight(value);
  }
}

function setTrackHeight(value: number): void {
  arrangementTrackHeightManual = true;
  arrangementTrackHeightFromPage = false;
  arrangementTrackHeight = clamp(value, 52, 180);
  applyViewHeights();
}

function setRowHeight(value: number): void {
  pianoRollRowHeightManual = true;
  pianoRollRowHeight = clamp(
    value,
    MIN_PIANO_ROLL_ROW_HEIGHT,
    MAX_PIANO_ROLL_ROW_HEIGHT
  );
  applyViewHeights();
}

/** After a track or row height change: the ↕ slider, the panel, the canvas and saved state. */
function applyViewHeights(): void {
  app.style.setProperty(
    "--arrangement-track-height",
    `${arrangementTrackHeight}px`
  );
  viewHeightSlider.value = String(
    viewMode === "arrangement" ? arrangementTrackHeight : pianoRollRowHeight
  );
  syncRangeFill(viewHeightSlider);
  updateCanvasSize();
  renderCanvas();
  persistWebviewState();
}

let viewHeightWheelRemainder = 0;

/**
 * Wheel steps match the slider's (4 px per track, 1 px per pitch row); scrolling
 * up makes rows taller, like zooming in. Small trackpad deltas add up to a step.
 */
function scaleViewHeightByWheel(event: WheelEvent): void {
  // macOS turns Shift + wheel into horizontal scrolling, so take the larger axis.
  const raw = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
  const pixels =
    event.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? raw * 40
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
        ? raw * 800
        : raw;
  viewHeightWheelRemainder += pixels;
  const steps = Math.trunc(viewHeightWheelRemainder / 30);
  if (steps === 0) {
    return;
  }
  viewHeightWheelRemainder -= steps * 30;
  if (viewMode === "arrangement") {
    setViewHeight(arrangementTrackHeight - steps * 4);
  } else {
    setViewHeight(pianoRollRowHeight - steps);
  }
}

type CanvasDrag = {
  kind: "scrub" | "pan";
  pointerId: number;
  startX: number;
  lastX: number;
  lastY: number;
  moved: boolean;
};

let canvasDrag: CanvasDrag | undefined;
let canvasDragFrame = 0;
let pendingScrubTime: number | undefined;

/** The time under a viewport x on the canvas, inside the visible window. */
function timeAtCanvasX(clientX: number): number {
  const bounds = canvas.getBoundingClientRect();
  const keyboardWidth = viewMode === "piano-roll" ? pianoKeyboardWidth : 0;
  const ratio = clamp(
    (clientX - bounds.left - keyboardWidth) /
      Math.max(1, bounds.width - keyboardWidth),
    0,
    1
  );
  return viewStart + ratio * (viewEnd - viewStart);
}

function startCanvasDrag(event: PointerEvent, kind: CanvasDrag["kind"]): void {
  canvasDrag = {
    kind,
    pointerId: event.pointerId,
    startX: event.clientX,
    lastX: event.clientX,
    lastY: event.clientY,
    moved: false
  };
  canvas.setPointerCapture(event.pointerId);
}

function moveCanvasDrag(event: PointerEvent): void {
  const drag = canvasDrag;
  if (!drag || event.pointerId !== drag.pointerId) {
    return;
  }
  // A few pixels of wobble on a click is not a drag.
  if (!drag.moved && Math.abs(event.clientX - drag.startX) < 3 && drag.kind === "scrub") {
    return;
  }
  drag.moved = true;
  canvas.dataset.drag = drag.kind;
  if (drag.kind === "scrub") {
    pendingScrubTime = timeAtCanvasX(event.clientX);
  } else {
    const bounds = canvas.getBoundingClientRect();
    const keyboardWidth = viewMode === "piano-roll" ? pianoKeyboardWidth : 0;
    const secondsPerPixel =
      (viewEnd - viewStart) / Math.max(1, bounds.width - keyboardWidth);
    const nextView = panViewWindow(
      -(event.clientX - drag.lastX) * secondsPerPixel,
      viewStart,
      viewEnd,
      midiDocument.duration
    );
    viewStart = nextView.start;
    viewEnd = nextView.end;
    canvasScroll.scrollTop -= event.clientY - drag.lastY;
  }
  drag.lastX = event.clientX;
  drag.lastY = event.clientY;
  // Pointer events can outpace the display; seek or redraw once per frame.
  if (!canvasDragFrame) {
    canvasDragFrame = requestAnimationFrame(flushCanvasDrag);
  }
}

function flushCanvasDrag(): void {
  canvasDragFrame = 0;
  if (destroyed) return;
  if (pendingScrubTime !== undefined) {
    const time = pendingScrubTime;
    pendingScrubTime = undefined;
    seekTo(time);
  } else {
    renderCanvas();
  }
}

function endCanvasDrag(event: PointerEvent): void {
  if (!canvasDrag || event.pointerId !== canvasDrag.pointerId) {
    return;
  }
  canvasDrag = undefined;
  delete canvas.dataset.drag;
  if (canvasDragFrame) {
    cancelAnimationFrame(canvasDragFrame);
    flushCanvasDrag();
  }
  if (canvas.hasPointerCapture(event.pointerId)) {
    canvas.releasePointerCapture(event.pointerId);
  }
}

/** A 2 px line through the lanes, hung from a small tab on the ruler's floor. */
function drawPlayhead(
  context: CanvasRenderingContext2D,
  x: number,
  headerHeight: number,
  height: number,
  color: string
): void {
  context.fillStyle = color;
  context.fillRect(x - 1, headerHeight, 2, height - headerHeight);
  const tabHeight = Math.min(12, headerHeight - 4);
  context.beginPath();
  context.roundRect(x - 5, headerHeight - tabHeight, 10, tabHeight, [2, 2, 5, 5]);
  context.fill();
}

/** The part of the canvas that shows time, right of the optional keyboard. */
type TimeAxis = { x: number; width: number };

function timeToCanvasX(time: number, axis: TimeAxis): number {
  const windowDuration = Math.max(0.001, viewEnd - viewStart);
  return axis.x + ((time - viewStart) / windowDuration) * axis.width;
}

/** Fill a stretch of time between two heights, cut to the visible window. */
function fillTimeSpan(
  context: CanvasRenderingContext2D,
  span: Span,
  axis: TimeAxis,
  top: number,
  bottom: number
): void {
  const left = timeToCanvasX(Math.max(span.start, viewStart), axis);
  const right = timeToCanvasX(Math.min(span.end, viewEnd), axis);
  if (right > left) {
    context.fillRect(left, top, right - left, bottom - top);
  }
}

/**
 * The page's background, right after the player's own. An image spans the whole piece
 * and every row, so zooming shows the part of it at the times in view; a color also
 * fills the space below the last track. Returns whether there was one to draw.
 */
function drawPageBackground(
  context: CanvasRenderingContext2D,
  axis: TimeAxis,
  top: number,
  rowsBottom: number,
  bottom: number
): boolean {
  if (!pageBackground) {
    return false;
  }
  if ("color" in pageBackground) {
    context.fillStyle = pageBackground.color;
    context.fillRect(axis.x, top, axis.width, bottom - top);
    return true;
  }
  const size = getImageSize(pageBackground.image);
  if (size.width <= 0 || size.height <= 0) {
    return false;
  }
  const columns = getVisibleImageColumns(
    viewStart,
    viewEnd,
    midiDocument.duration,
    size.width
  );
  context.drawImage(
    pageBackground.image,
    columns.x,
    0,
    columns.width,
    size.height,
    axis.x,
    top,
    axis.width,
    rowsBottom - top
  );
  return true;
}

/** The tint of "fill" regions, drawn before the notes so they sit on top. */
function drawRegionTint(
  context: CanvasRenderingContext2D,
  marked: readonly Region[],
  axis: TimeAxis,
  top: number,
  bottom: number
): void {
  context.save();
  context.globalAlpha = REGION_TINT_ALPHA;
  for (const region of marked) {
    if (region.notes === "fill") {
      setRegionColor(context, region.color);
      fillTimeSpan(context, region, axis, top, bottom);
    }
  }
  context.restore();
}

/** Fade the notes outside every "fade" region at once, so several never add up. */
function drawRegionFade(
  context: CanvasRenderingContext2D,
  marked: readonly Region[],
  axis: TimeAxis,
  top: number,
  bottom: number,
  background: string
): void {
  const kept = marked.filter((region) => region.notes === "fade");
  if (kept.length === 0) {
    return;
  }
  context.save();
  context.fillStyle = background;
  context.globalAlpha = REGION_FADE_ALPHA;
  for (const span of spansOutside(kept, viewStart, viewEnd)) {
    fillTimeSpan(context, span, axis, top, bottom);
  }
  context.restore();
}

/** Lines at a region's ends, where they are in view, in the context's stroke style. */
function strokeRegionEnds(
  context: CanvasRenderingContext2D,
  region: Region,
  axis: TimeAxis,
  top: number,
  bottom: number
): void {
  for (const time of [region.start, region.end]) {
    if (time < viewStart || time > viewEnd) {
      continue;
    }
    // Whole at the edges of the view too, and never on the keyboard.
    const x = clamp(
      timeToCanvasX(time, axis),
      axis.x + context.lineWidth / 2,
      axis.x + axis.width - context.lineWidth / 2
    );
    context.beginPath();
    context.moveTo(x, top);
    context.lineTo(x, bottom);
    context.stroke();
  }
}

/** The regions' lines over the notes, through the rows that rowsOf gives for each. */
function drawRegionLines(
  context: CanvasRenderingContext2D,
  axis: TimeAxis,
  rowsOf: (region: Region) => readonly Span[]
): void {
  for (const region of regions) {
    if (region.notes === "none") {
      continue;
    }
    context.save();
    setRegionColor(context, region.color);
    context.lineWidth = region.notes === "fill" ? 1.5 : 1;
    context.globalAlpha = region.notes === "lines" ? 0.75 : 0.9;
    context.setLineDash(region.notes === "lines" ? [3, 3] : []);
    // Neighboring rows are joined so the line has no seams and dashes run on.
    for (const row of mergeSpans(rowsOf(region))) {
      strokeRegionEnds(context, region, axis, row.start, row.end);
    }
    context.restore();
  }
}

/** The regions' marks on the ruler, whichever tracks they mark below it. */
function drawRegionRuler(
  context: CanvasRenderingContext2D,
  axis: TimeAxis,
  headerHeight: number
): void {
  for (const region of regions) {
    context.save();
    setRegionColor(context, region.color);
    if (region.ruler === "band") {
      fillTimeSpan(context, region, axis, headerHeight - REGION_BAND_HEIGHT, headerHeight);
    } else if (region.ruler === "tint") {
      context.globalAlpha = REGION_TINT_ALPHA;
      fillTimeSpan(context, region, axis, 0, headerHeight);
      context.globalAlpha = 0.9;
      context.lineWidth = 1.5;
      strokeRegionEnds(context, region, axis, 0, headerHeight);
    }
    context.restore();
  }
}

function renderArrangementCanvas(
  context: CanvasRenderingContext2D,
  palette: {
    width: number;
    height: number;
    background: string;
    raised: string;
    border: string;
    muted: string;
    playhead: string;
    interfaceFont: string;
  }
): void {
  const {
    width,
    height,
    background,
    raised,
    border,
    muted,
    playhead,
    interfaceFont
  } = palette;
  const headerHeight = getCanvasHeaderHeight();
  const windowDuration = Math.max(0.001, viewEnd - viewStart);

  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.fillStyle = raised;
  context.fillRect(0, 0, width, headerHeight);

  const timeAxis = { x: 0, width };
  const anyTrackSoloed = anyTrackSoloedAnywhere();
  const lanes = trackLaneOrder().map((lane, position) => ({
    track: (lane.kind === "audio" ? audioTracks : tracks)[lane.index]!,
    regions: regions.filter((region) => regionCoversLane(region, lane)),
    start: headerHeight + position * arrangementTrackHeight,
    end: headerHeight + (position + 1) * arrangementTrackHeight
  }));
  drawPageBackground(
    context,
    timeAxis,
    headerHeight,
    headerHeight + lanes.length * arrangementTrackHeight,
    height
  );
  for (const lane of lanes) {
    context.fillStyle = lane.track.color;
    context.globalAlpha = isTrackAudible(lane.track, anyTrackSoloed)
      ? LANE_TINT_ALPHA
      : LANE_TINT_ALPHA / 3;
    context.fillRect(0, lane.start, width, arrangementTrackHeight);
    context.globalAlpha = 1;
    drawRegionTint(context, lane.regions, timeAxis, lane.start, lane.end);
  }
  const audibleTrackIds = getAudibleMidiTrackIds();
  drawAudioLanes(context, width, headerHeight, border);
  tracks.forEach((track, trackIndex) => {
    const laneY =
      headerHeight + trackLaneIndex("midi", trackIndex) * arrangementTrackHeight;
    context.strokeStyle = border;
    context.globalAlpha = 1;
    context.beginPath();
    context.moveTo(0, laneY + arrangementTrackHeight - 0.5);
    context.lineTo(width, laneY + arrangementTrackHeight - 0.5);
    context.stroke();
    context.globalAlpha = 1;

    const alphaScale = audibleTrackIds.has(track.id) ? 1 : MUTED_NOTE_ALPHA;
    let trackMinPitch = 127;
    let trackMaxPitch = 0;
    for (const note of track.notes) {
      trackMinPitch = Math.min(trackMinPitch, note.midi);
      trackMaxPitch = Math.max(trackMaxPitch, note.midi);
    }
    if (track.notes.length === 0) {
      trackMinPitch = 0;
      trackMaxPitch = 127;
    }
    for (const note of track.notes) {
      const noteEnd = note.time + Math.max(note.duration, 0.004);
      if (noteEnd < viewStart || note.time > viewEnd) {
        continue;
      }
      const rect = getArrangementNoteRect(
        note,
        trackMinPitch,
        trackMaxPitch,
        trackLaneIndex("midi", trackIndex),
        arrangementTrackHeight,
        headerHeight,
        width,
        viewStart,
        viewEnd
      );
      context.fillStyle = track.color;
      context.globalAlpha = (0.5 + note.velocity * 0.5) * alphaScale;
      context.beginPath();
      context.roundRect(
        rect.x,
        rect.y,
        rect.width,
        rect.height,
        Math.min(2, rect.height / 2, rect.width / 2)
      );
      context.fill();
      context.globalAlpha = 1;
    }
  });

  drawMusicalRuler(context, {
    xOrigin: 0,
    contentWidth: width,
    height,
    headerHeight,
    border,
    muted,
    interfaceFont
  });

  for (const lane of lanes) {
    // Stops short of the line between lanes.
    drawRegionFade(context, lane.regions, timeAxis, lane.start, lane.end - 1, background);
  }
  drawRegionLines(context, timeAxis, (region) =>
    lanes.filter((lane) => lane.regions.includes(region))
  );
  drawRegionRuler(context, timeAxis, headerHeight);
  context.strokeStyle = border;
  context.globalAlpha = 0.9;
  context.beginPath();
  context.moveTo(0, headerHeight - 0.5);
  context.lineTo(width, headerHeight - 0.5);
  context.stroke();
  context.globalAlpha = 1;

  const playheadX =
    ((playback.currentTime - viewStart) / windowDuration) * width;
  if (playheadX >= 0 && playheadX <= width) {
    drawPlayhead(context, playheadX, headerHeight, height, playhead);
  }
}

/** Solo is page-wide: soloing a recording silences unsoloed MIDI tracks and vice versa. */
function anyTrackSoloedAnywhere(): boolean {
  return hasSoloedTracks(tracks) || hasSoloedTracks(audioTracks);
}

function getAudibleMidiTrackIds(): Set<string> {
  const anyTrackSoloed = anyTrackSoloedAnywhere();
  return new Set(
    tracks
      .filter((track) => isTrackAudible(track, anyTrackSoloed))
      .map((track) => track.id)
  );
}

/** See getEngineTrackIds: keep a timed sequence loaded even when nothing MIDI is audible. */
function getEngineMidiTrackIds(): Set<string> {
  const audible = getAudibleMidiTrackIds();
  return audible.size > 0 ? audible : getEngineTrackIds(tracks);
}

function getAudibleAudioTracks(): AudioTrackModel[] {
  const anyTrackSoloed = anyTrackSoloedAnywhere();
  return audioTracks.filter((track) => isTrackAudible(track, anyTrackSoloed));
}

function findAnyTrack(id: string | undefined): TrackModel | AudioTrackModel | undefined {
  return (
    tracks.find((candidate) => candidate.id === id) ??
    audioTracks.find((candidate) => candidate.id === id)
  );
}

function applyAudioTrackStates(): void {
  const audible = new Set(getAudibleAudioTracks());
  for (const track of audioTracks) {
    track.output?.gain.setTargetAtTime(
      audible.has(track) ? clamp(track.gain, 0, 1) : 0,
      track.output.context.currentTime,
      0.01
    );
  }
}

let previousClockSample: ClockSample | undefined;

function syncAudioTracks(): void {
  if (audioTracks.length === 0) {
    return;
  }
  const context = audioContext;
  const masterRunning = Boolean(
    context &&
      playback.playing &&
      !playback.rebuilding &&
      sequencer &&
      !sequencer.paused
  );
  const masterTime =
    masterRunning && sequencer
      ? sequencer.currentHighResolutionTime
      : playback.currentTime;
  const clockSample =
    masterRunning && context
      ? { contextTime: context.currentTime, masterTime }
      : undefined;
  const masterSettled = Boolean(
    clockSample && isMasterClockSettled(previousClockSample, clockSample)
  );
  previousClockSample = clockSample;
  for (const track of audioTracks) {
    if (!track.buffer) {
      continue;
    }
    if (track.source && track.source.context !== context) {
      stopAudioSource(track);
    }
    const plan = planAudioSync({
      masterTime,
      masterRunning,
      masterSettled,
      offset: track.offset,
      duration: track.buffer.duration,
      sourcePosition:
        track.source && context
          ? track.sourceBufferOffset + (context.currentTime - track.sourceStartTime)
          : undefined
    });
    if (plan.action === "stop") {
      stopAudioSource(track);
    } else if (plan.action === "start" && context) {
      stopAudioSource(track);
      startAudioSource(track, context, plan.delay, plan.bufferOffset);
    }
  }
}

function startAudioSource(
  track: AudioTrackModel,
  context: AudioContext,
  delay: number,
  bufferOffset: number
): void {
  if (!track.buffer) {
    return;
  }
  if (!track.output || track.output.context !== context) {
    track.output?.disconnect();
    track.output = context.createGain();
    track.output.connect(context.destination);
    applyAudioTrackStates();
  }
  const source = context.createBufferSource();
  source.buffer = track.buffer;
  source.connect(track.output);
  const startTime = context.currentTime + delay;
  source.start(startTime, bufferOffset);
  source.addEventListener("ended", () => {
    if (track.source === source) {
      track.source = undefined;
    }
  });
  track.source = source;
  track.sourceStartTime = startTime;
  track.sourceBufferOffset = bufferOffset;
}

function stopAudioSource(track: AudioTrackModel): void {
  const source = track.source;
  track.source = undefined;
  if (!source) {
    return;
  }
  try {
    source.stop();
  } catch {
    // Already stopped.
  }
  source.disconnect();
}

async function loadAudioTrack(track: AudioTrackModel): Promise<void> {
  try {
    const bytes = await fetchArrayBuffer(track.url, track.label);
    if (destroyed) return;
    const decoder = new OfflineAudioContext(2, 1, AUDIO_DECODE_SAMPLE_RATE);
    const buffer = await decoder.decodeAudioData(bytes);
    if (destroyed) {
      return;
    }
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) =>
      buffer.getChannelData(index)
    );
    track.buffer = buffer;
    track.peaks = computeWaveformPeaks(
      channels,
      Math.max(1, Math.round(buffer.duration * WAVEFORM_BINS_PER_SECOND))
    );
    track.status = "ready";
  } catch {
    track.status = "error";
  }
  if (!destroyed) {
    renderTrackList();
    renderCanvas();
  }
}

function getExportAudioLayers(): Array<{ buffer: AudioBuffer; offset: number; gain: number }> {
  return getAudibleAudioTracks().flatMap((track) =>
    track.buffer
      ? [{ buffer: track.buffer, offset: track.offset, gain: clamp(track.gain, 0, 1) }]
      : []
  );
}

function drawAudioLanes(
  context: CanvasRenderingContext2D,
  width: number,
  headerHeight: number,
  border: string
): void {
  const audible = new Set(getAudibleAudioTracks());
  const windowDuration = Math.max(0.001, viewEnd - viewStart);
  audioTracks.forEach((track, index) => {
    const laneY = headerHeight + trackLaneIndex("audio", index) * arrangementTrackHeight;
    const isAudible = audible.has(track);
    context.strokeStyle = border;
    context.beginPath();
    context.moveTo(0, laneY + arrangementTrackHeight - 0.5);
    context.lineTo(width, laneY + arrangementTrackHeight - 0.5);
    context.stroke();
    context.globalAlpha = 1;
    const peaks = track.peaks;
    if (!peaks || !track.buffer) {
      return;
    }
    const centerY = laneY + arrangementTrackHeight / 2;
    const halfHeight = Math.max(4, arrangementTrackHeight / 2 - 8);
    context.fillStyle = track.color;
    context.globalAlpha = isAudible ? 0.85 : 0.3;
    const secondsPerBin = track.buffer.duration / peaks.length;
    for (let x = 0; x < width; x++) {
      const start = viewStart + (x / width) * windowDuration - track.offset;
      const end = viewStart + ((x + 1) / width) * windowDuration - track.offset;
      const firstBin = Math.max(0, Math.floor(start / secondsPerBin));
      const lastBin = Math.min(peaks.length, Math.ceil(end / secondsPerBin));
      let peak = 0;
      for (let bin = firstBin; bin < lastBin; bin++) {
        peak = Math.max(peak, peaks[bin] ?? 0);
      }
      if (peak > 0) {
        const barHeight = Math.max(1, peak * halfHeight);
        context.fillRect(x, centerY - barHeight, 1, barHeight * 2);
      }
    }
    context.globalAlpha = 1;
  });
}

/**
 * The tile for a recording, beside the instrument icons on MIDI rows: the
 * recording's own waveform in the track's color, so vocals, drums and bass
 * look different at a glance.
 */
function paintAudioCovers(): void {
  for (const track of audioTracks) {
    const canvas = app.querySelector<HTMLCanvasElement>(
      `canvas[data-audio-art="${CSS.escape(track.id)}"]`
    );
    if (canvas) {
      paintAudioCover(canvas, track);
    }
  }
}

function paintAudioCover(canvas: HTMLCanvasElement, track: AudioTrackModel): void {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) {
    return;
  }
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const context = canvas.getContext("2d");
  if (!context) {
    return;
  }
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);
  // The tile behind the canvas carries the tint; the ink is the tile's icon color.
  context.fillStyle = getComputedStyle(canvas).color || `rgb(${track.rgb})`;

  const inset = Math.max(4, Math.round(width * 0.16));
  const innerWidth = Math.max(1, width - inset * 2);
  const centerY = height / 2;
  const reach = Math.max(2, height / 2 - inset);
  const peaks = track.peaks;
  if (!peaks || peaks.length === 0) {
    context.fillRect(inset, centerY - 0.75, innerWidth, 1.5);
    return;
  }

  const barWidth = 2;
  const gap = 1.5;
  const bars = Math.max(1, Math.floor((innerWidth + gap) / (barWidth + gap)));
  let loudest = 0;
  for (const value of peaks) {
    loudest = Math.max(loudest, value);
  }
  for (let index = 0; index < bars; index++) {
    const from = Math.floor((index / bars) * peaks.length);
    const to = Math.max(from + 1, Math.floor(((index + 1) / bars) * peaks.length));
    let peak = 0;
    for (let bin = from; bin < to; bin++) {
      peak = Math.max(peak, peaks[bin] ?? 0);
    }
    // Normalized with a gentle curve so quiet stems still read as shapes.
    const level = loudest > 0 ? Math.pow(peak / loudest, 0.7) : 0;
    const half = Math.max(0.75, level * reach);
    context.beginPath();
    context.roundRect(inset + index * (barWidth + gap), centerY - half, barWidth, half * 2, 1);
    context.fill();
  }
}

function describeAudioTrack(track: AudioTrackModel): string {
  if (track.status === "loading") {
    return "Audio · loading…";
  }
  if (track.status === "error") {
    return "Audio · could not be loaded";
  }
  const offset = track.offset
    ? ` · starts ${track.offset > 0 ? "+" : ""}${track.offset.toFixed(2)} s`
    : "";
  return `Audio${offset}`;
}

function renderAudioTrackRow(
  track: AudioTrackModel,
  _index: number,
  anyTrackSoloed: boolean
): string {
  const percent = Math.round(track.gain * 100);
  return `
    <div
      class="track-row track-row-audio"
      style="--track-rgb: ${track.rgb}"
      data-track-id="${escapeHtml(track.id)}"
      data-enabled="${isTrackAudible(track, anyTrackSoloed)}"
      data-muted="${!track.enabled}"
      data-solo="${track.solo}"
    >
      <span class="track-tile" title="${escapeHtml(track.label)}">
        <canvas class="track-audio-art" data-audio-art="${escapeHtml(track.id)}" aria-hidden="true"></canvas>
      </span>
      <span class="track-name" title="${escapeHtml(track.label)}">${escapeHtml(track.label)}</span>
      ${renderTrackMixButtons(track, track.label)}
      <span class="track-copy">
        <span class="track-meta">${describeAudioTrack(track)}</span>
      </span>
      <label class="track-volume" data-boosted="false" title="Track volume: ${describeTrackVolume(track.gain)}">
        <input
          class="track-volume-slider range-input"
          type="range"
          min="0"
          max="100"
          step="1"
          value="${percent}"
          aria-label="${escapeHtml(track.label)} volume"
          aria-valuetext="${describeTrackVolume(track.gain)}"
        >
        <span class="track-volume-value" aria-hidden="true">${percent}</span>
      </label>
    </div>
  `;
}

function tracksWithAudibility(
  sourceTracks: TrackModel[] = tracks
): TrackModel[] {
  const anyTrackSoloed = anyTrackSoloedAnywhere();
  return sourceTracks.map((track) => ({
    ...track,
    enabled: isTrackAudible(track, anyTrackSoloed)
  }));
}

function drawMusicalRuler(
  context: CanvasRenderingContext2D,
  options: {
    xOrigin: number;
    contentWidth: number;
    height: number;
    headerHeight: number;
    border: string;
    muted: string;
    interfaceFont: string;
  }
): void {
  const {
    xOrigin,
    contentWidth,
    height,
    headerHeight,
    border,
    muted,
    interfaceFont
  } = options;
  const windowDuration = Math.max(0.001, viewEnd - viewStart);
  const quarter = midiDocument.ppq;
  const centerTick = midiDocument.original.secondsToMIDITicks(
    (viewStart + viewEnd) / 2
  );
  const quarterStart = midiDocument.original.midiTicksToSeconds(centerTick);
  const quarterEnd = midiDocument.original.midiTicksToSeconds(
    centerTick + quarter
  );
  const quarterWidth =
    (Math.abs(quarterEnd - quarterStart) / windowDuration) * contentWidth;
  const subdivision = chooseRulerSubdivision(quarterWidth);
  const tickStep = quarter / subdivision;
  const startTick = Math.max(
    0,
    Math.floor(
      midiDocument.original.secondsToMIDITicks(viewStart) / tickStep
    ) * tickStep
  );
  const endTick =
    midiDocument.original.secondsToMIDITicks(viewEnd) + tickStep;
  context.font = `${canvasLabelSize} ${interfaceFont}`;
  context.textBaseline = "middle";
  let lastGridX = -Infinity;
  let lastLabelX = -Infinity;

  for (let tick = startTick; tick <= endTick; tick += tickStep) {
    const seconds = midiDocument.original.midiTicksToSeconds(tick);
    const x =
      xOrigin + ((seconds - viewStart) / windowDuration) * contentWidth;
    if (x < xOrigin - 1 || x > xOrigin + contentWidth + 1) {
      continue;
    }
    const measures = ticksToMeasures(
      tick,
      midiDocument.ppq,
      midiDocument.timeSignatures
    );
    const isMeasure = Math.abs(measures - Math.round(measures)) < 0.001;
    const quarterPosition = tick / quarter;
    const isBeat =
      Math.abs(quarterPosition - Math.round(quarterPosition)) < 0.001;
    const kind = isMeasure
      ? "measure"
      : isBeat
        ? "beat"
        : "subdivision";

    if ((isMeasure || isBeat) && (isMeasure || x - lastGridX >= 4)) {
      context.strokeStyle = border;
      context.globalAlpha = isMeasure ? 0.52 : 0.14;
      context.lineWidth = isMeasure ? 1 : 0.5;
      context.beginPath();
      context.moveTo(x, isMeasure ? 0 : headerHeight);
      context.lineTo(x, height);
      context.stroke();
      lastGridX = x;
    }

    context.strokeStyle = border;
    context.globalAlpha = isMeasure ? 0.8 : isBeat ? 0.58 : 0.34;
    context.lineWidth = isMeasure ? 1 : 0.75;
    context.beginPath();
    context.moveTo(x, headerHeight - getRulerTickLength(kind));
    context.lineTo(x, headerHeight);
    context.stroke();
    context.globalAlpha = 1;

    if (isMeasure && x - lastLabelX >= 44) {
      context.fillStyle = muted;
      context.fillText(String(Math.round(measures) + 1), x + 5, headerHeight / 2);
      lastLabelX = x;
    }
  }
  context.globalAlpha = 1;
}

function setSoundFontState(state: SoundFontState, message: string): void {
  soundFontState = state;
  soundFontButton.dataset.state = state;
  updateSoundFontControl();
  showStatus(message);
  updateTransportButtons();
}

function updateSoundFontControl(): void {
  soundFontModeElement.textContent = soundFontIsCustom
    ? "Custom"
    : "Default";
  soundFontButton.setAttribute(
    "aria-label",
    `SoundFont: ${soundFontLabel}. Open SoundFont menu`
  );
  defaultSoundFontOption.setAttribute(
    "aria-checked",
    String(!soundFontIsCustom)
  );
  customSoundFontOption.setAttribute(
    "aria-checked",
    String(soundFontIsCustom)
  );
}

function toggleSoundFontMenu(): void {
  const nextOpen = soundFontMenu.hidden;
  soundFontMenu.hidden = !nextOpen;
  soundFontButton.setAttribute("aria-expanded", String(nextOpen));
  if (nextOpen) {
    closeSettingsPanel();
    hideStatus();
    (soundFontIsCustom
      ? customSoundFontOption
      : defaultSoundFontOption
    ).focus();
  }
}

function closeSoundFontMenu(): void {
  soundFontMenu.hidden = true;
  soundFontButton.setAttribute("aria-expanded", "false");
}

function toggleSettingsPanel(): void {
  const nextOpen = settingsPanel.hidden;
  settingsPanel.hidden = !nextOpen;
  settingsButton.setAttribute("aria-expanded", String(nextOpen));
  if (nextOpen) {
    closeSoundFontMenu();
    hideStatus();
    syncSettingsPanel();
    headingSetting.focus();
  }
}

function closeSettingsPanel(): void {
  settingsPanel.hidden = true;
  settingsButton.setAttribute("aria-expanded", "false");
}

/** The page's bar heights unless the visitor picked their own; unset keeps the CSS default. */
function applyBarHeights(): void {
  for (const [property, height] of [
    ["--cp-heading-height", visitorHeadingHeight ?? pageHeadingHeight],
    ["--cp-transport-height", visitorTransportHeight ?? pageTransportHeight]
  ] as const) {
    if (height === undefined) {
      app.style.removeProperty(property);
    } else {
      app.style.setProperty(property, `${height}px`);
    }
  }
}

/** A new heading height doesn't resize the canvas, so redraw the ruler here. */
function applyBarHeightChange(): void {
  applyBarHeights();
  updateCanvasSize();
  renderCanvas();
  persistWebviewState();
}

/** Back to the page's sizes: its attributes where it set them, else the built-in ones. */
function resetDisplaySettings(): void {
  visitorHeadingHeight = undefined;
  visitorTransportHeight = undefined;
  applyBarHeights();
  arrangementTrackHeightFromPage = pageTrackHeight !== undefined;
  arrangementTrackHeightManual = pageTrackHeight !== undefined;
  arrangementTrackHeight = pageTrackHeight ?? DEFAULT_ARRANGEMENT_TRACK_HEIGHT;
  pianoRollRowHeightManual = false;
  applyViewHeights();
  // Reset disables itself; keep keyboard focus in the panel.
  headingSetting.focus();
}

/** Show the sizes in use, and offer Reset only while one of them is the visitor's. */
function syncSettingsPanel(): void {
  if (!settingsPanel) {
    return;
  }
  const values: [HTMLInputElement, number][] = [
    [
      headingSetting,
      visitorHeadingHeight ?? pageHeadingHeight ?? DEFAULT_HEADING_HEIGHT
    ],
    [
      transportSetting,
      visitorTransportHeight ?? pageTransportHeight ?? DEFAULT_TRANSPORT_HEIGHT
    ],
    [trackHeightSetting, arrangementTrackHeight],
    [rowHeightSetting, pianoRollRowHeight]
  ];
  for (const [input, value] of values) {
    input.value = String(value);
    syncRangeFill(input);
    const output = input.nextElementSibling;
    if (output) {
      output.textContent = `${value} px`;
    }
  }
  // Rows shorter than it takes to fill the view stretch to fill it, so show the
  // height the Roll view actually draws.
  const fitRowHeight =
    (canvasScroll.clientHeight - getCanvasHeaderHeight()) /
    Math.max(1, maxPitch - minPitch + 1);
  const rowOutput = rowHeightSetting.nextElementSibling;
  if (rowOutput && fitRowHeight > pianoRollRowHeight + 0.05) {
    rowOutput.textContent = `${
      fitRowHeight < 10 ? fitRowHeight.toFixed(1) : Math.round(fitRowHeight)
    } px`;
    rowOutput.setAttribute(
      "title",
      pianoRollRowHeightManual
        ? `Set to ${pianoRollRowHeight} px; rows stretch to fill the view`
        : "Rows fit the view until you set a height"
    );
  } else {
    rowOutput?.removeAttribute("title");
  }
  settingsReset.disabled =
    visitorHeadingHeight === undefined &&
    visitorTransportHeight === undefined &&
    !(arrangementTrackHeightManual && !arrangementTrackHeightFromPage) &&
    !pianoRollRowHeightManual;
}

function showStatus(message: string): void {
  statusToast.textContent = message;
  statusToast.hidden = false;
}

function hideStatus(): void {
  statusToast.hidden = true;
}

function renderEmptyState(): void {
  app.innerHTML = `
    <section class="empty-screen" role="status">
      <div aria-hidden="true">♪</div>
      <div>
        <strong>No playable notes found</strong>
        <span>${escapeHtml(fileName)} contains no paired note-on and note-off events to display.</span>
      </div>
    </section>
  `;
  app.setAttribute("aria-busy", "false");
}

function renderError(error: unknown): void {
  const reason =
    error instanceof Error ? error.message : "The file is not a supported MIDI sequence.";
  app.innerHTML = `
    <section class="error-screen" role="alert">
      <div aria-hidden="true">!</div>
      <div>
        <strong>MIDI could not be opened</strong>
        <span>${escapeHtml(reason)} Check that the file is a valid .mid or .midi file.</span>
      </div>
    </section>
  `;
  app.setAttribute("aria-busy", "false");
}

function formatTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const wholeSeconds = Math.floor(safe % 60);
  const milliseconds = Math.floor((safe % 1) * 1000);
  return `${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")}.${String(milliseconds).padStart(3, "0")}`;
}

function formatMusicalPosition(seconds: number): string {
  const ticks = midiDocument.original.secondsToMIDITicks(seconds);
  const measures = ticksToMeasures(
    ticks,
    midiDocument.ppq,
    midiDocument.timeSignatures
  );
  const bar = Math.floor(measures) + 1;
  const signature = signatureAtTick(
    ticks,
    midiDocument.timeSignatures
  );
  const beatsPerBar = signature.numerator;
  const fraction = measures - Math.floor(measures);
  const exactBeat = fraction * beatsPerBar;
  const beat = Math.floor(exactBeat) + 1;
  const subdivision = Math.floor(
    (exactBeat - Math.floor(exactBeat)) * midiDocument.ppq
  );
  return `${bar}.${beat}.${String(subdivision).padStart(3, "0")}`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function mergeViewerState(
  persisted: Partial<PersistedViewerState>,
  local: Partial<PersistedViewerState>
): Partial<PersistedViewerState> {
  return {
    ...persisted,
    ...local,
    tracks: {
      ...(persisted.tracks ?? {}),
      ...(local.tracks ?? {})
    }
  };
}

function requireElement<T extends Element>(selector: string): T {
  const element = app.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Required interface element is missing: ${selector}`);
  }
  return element;
}

async function fetchArrayBuffer(url: string, label: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${label} could not be read (HTTP ${response.status}).`);
  }
  return response.arrayBuffer();
}

return {
  get duration() {
    return midiDocument?.duration ?? 0;
  },
  get trackCount() {
    return tracks.length + audioTracks.length;
  },
  get trackHeight() {
    return arrangementTrackHeightManual ? arrangementTrackHeight : undefined;
  },
  get currentTime() {
    return playback.currentTime;
  },
  get playing() {
    return playback.playing;
  },
  ready,
  play: async () => {
    await ready;
    if (!destroyed && !playback.playing && midiDocument) {
      await startPlayback();
    }
  },
  pause: () => {
    if (midiDocument) {
      pausePlayback();
    }
  },
  stop: () => {
    if (midiDocument) {
      stop();
    }
  },
  redraw: repaint,
  seek: (seconds: number) => {
    if (midiDocument) {
      seekTo(clamp(seconds, 0, midiDocument.duration));
    }
  },
  setSoundFont: (source: SoundFontSource) => {
    if (destroyed) return;
    playRequest++;
    soundFontUri = source.url;
    soundFontLabel = source.label;
    soundFontIsCustom = source.custom;
    if (!midiDocument || tracks.length === 0) {
      return;
    }
    updateSoundFontControl();
    soundFontLoadPromise = loadSoundFont(soundFontUri, soundFontLabel);
    void soundFontLoadPromise;
  },
  setRegions: (sources: readonly RegionSource[]) => {
    regionSources = sources;
    if (midiDocument) {
      regions = resolveRegions(regionSources, midiDocument.duration);
      repaint();
    }
  },
  setBackground: (source: BackgroundSource | null | undefined) => {
    if (!destroyed) {
      backgroundLoader.set(source);
    }
  },
  destroy: () => {
    if (destroyed) return;
    destroyed = true;
    backgroundLoader.dispose();
    pageBackground = undefined;
    engineGeneration++;
    playRequest++;
    playback.finish();
    releaseEngine();
    cancelAnimationFrame(animationFrame);
    for (const track of audioTracks) {
      stopAudioSource(track);
      track.output?.disconnect();
      track.buffer = undefined;
      track.peaks = undefined;
    }
    for (const dispose of disposers.splice(0)) {
      dispose();
    }
  }
};
}

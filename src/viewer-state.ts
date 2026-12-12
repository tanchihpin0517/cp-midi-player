import {
  clampBarHeight,
  HEADING_HEIGHT_RANGE,
  TRANSPORT_HEIGHT_RANGE
} from "./bar-heights.ts";
import { MAX_TRACK_GAIN } from "./track-mixer.ts";
import {
  normalizeTrackPreset,
  type TrackPresetSelection
} from "./track-preset.ts";

export type ViewerMode = "piano-roll" | "arrangement";

export type PersistedTrackState = {
  enabled: boolean;
  solo: boolean;
  gain: number;
  presetOverride?: TrackPresetSelection | null;
};

export type PersistedViewerState = {
  presetDefaultsVersion: number;
  followPlayhead: boolean;
  viewMode: ViewerMode;
  arrangementTrackHeight: number;
  arrangementTrackHeightManual: boolean;
  pianoRollRowHeight: number;
  /** The visitor set the row height; otherwise rows fit the view. */
  pianoRollRowHeightManual?: boolean;
  /** Bar heights the visitor picked in the settings panel; unset follows the page. */
  headingHeight?: number;
  transportHeight?: number;
  trackRailCollapsed: boolean;
  tracks: Record<string, PersistedTrackState>;
};

export const DEFAULT_ARRANGEMENT_TRACK_HEIGHT = 88;
export const DEFAULT_PIANO_ROLL_ROW_HEIGHT = 8;
/** Pitch rows can shrink to 1 px, so the whole range fits a short player. */
export const MIN_PIANO_ROLL_ROW_HEIGHT = 1;
export const MAX_PIANO_ROLL_ROW_HEIGHT = 24;
export const CURRENT_PRESET_DEFAULTS_VERSION = 2;

export function normalizeViewerState(
  value: unknown
): Partial<PersistedViewerState> {
  if (!value || typeof value !== "object") {
    return {};
  }
  const candidate = value as Record<string, unknown>;
  const legacyGains = isRecord(candidate.trackGains)
    ? candidate.trackGains
    : {};
  const legacyEnabled = isRecord(candidate.trackEnabled)
    ? candidate.trackEnabled
    : {};
  const tracks: Record<string, PersistedTrackState> = {};

  if (isRecord(candidate.tracks)) {
    for (const [trackId, raw] of Object.entries(candidate.tracks)) {
      if (!isRecord(raw)) {
        continue;
      }
      const presetOverride = normalizeTrackPreset(raw.presetOverride);
      tracks[trackId] = {
        enabled: raw.enabled !== false,
        solo: raw.solo === true,
        gain: clampNumber(raw.gain, 0, MAX_TRACK_GAIN, 1),
        ...(presetOverride !== undefined ? { presetOverride } : {})
      };
    }
  }
  for (const trackId of new Set([
    ...Object.keys(legacyGains),
    ...Object.keys(legacyEnabled)
  ])) {
    tracks[trackId] = {
      enabled: legacyEnabled[trackId] !== false,
      solo: false,
      gain: clampNumber(legacyGains[trackId], 0, MAX_TRACK_GAIN, 1)
    };
  }

  return {
    presetDefaultsVersion:
      typeof candidate.presetDefaultsVersion === "number"
        ? candidate.presetDefaultsVersion
        : undefined,
    followPlayhead:
      typeof candidate.followPlayhead === "boolean"
        ? candidate.followPlayhead
        : undefined,
    viewMode:
      candidate.viewMode === "arrangement" || candidate.viewMode === "piano-roll"
        ? candidate.viewMode
        : undefined,
    arrangementTrackHeight: clampNumber(
      candidate.arrangementTrackHeight,
      52,
      180,
      DEFAULT_ARRANGEMENT_TRACK_HEIGHT
    ),
    arrangementTrackHeightManual:
      typeof candidate.arrangementTrackHeightManual === "boolean"
        ? candidate.arrangementTrackHeightManual
        : undefined,
    pianoRollRowHeight: clampNumber(
      candidate.pianoRollRowHeight,
      MIN_PIANO_ROLL_ROW_HEIGHT,
      MAX_PIANO_ROLL_ROW_HEIGHT,
      DEFAULT_PIANO_ROLL_ROW_HEIGHT
    ),
    pianoRollRowHeightManual:
      typeof candidate.pianoRollRowHeightManual === "boolean"
        ? candidate.pianoRollRowHeightManual
        : undefined,
    headingHeight: clampBarHeight(
      typeof candidate.headingHeight === "number" ? candidate.headingHeight : undefined,
      HEADING_HEIGHT_RANGE
    ),
    transportHeight: clampBarHeight(
      typeof candidate.transportHeight === "number" ? candidate.transportHeight : undefined,
      TRANSPORT_HEIGHT_RANGE
    ),
    trackRailCollapsed:
      typeof candidate.trackRailCollapsed === "boolean"
        ? candidate.trackRailCollapsed
        : undefined,
    tracks
  };
}

export function collectViewerTrackState(
  tracks: readonly {
    id: string;
    enabled: boolean;
    solo: boolean;
    gain: number;
    presetOverride: TrackPresetSelection | null;
  }[]
): Record<string, PersistedTrackState> {
  return Object.fromEntries(
    tracks.map((track) => [
      track.id,
      {
        enabled: track.enabled,
        solo: track.solo,
        gain: clampNumber(track.gain, 0, MAX_TRACK_GAIN, 1),
        presetOverride: track.presetOverride
      }
    ])
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

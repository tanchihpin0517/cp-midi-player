const RULER_MARKS = ["tint", "band", "none"] as const;
const NOTES_MARKS = ["fill", "lines", "fade", "none"] as const;

/** On the ruler: a tint with lines at both ends, a band along its floor, or nothing. */
export type RegionRulerMark = (typeof RULER_MARKS)[number];

/**
 * On the notes: a tint with lines at both ends, dashed lines alone, everything else
 * faded, or nothing.
 */
export type RegionNotesMark = (typeof NOTES_MARKS)[number];

/** A stretch of time to mark, as the page describes it. */
export type RegionSource = {
  /** Seconds. */
  start: number;
  /** Seconds; a region that does not end after its start is ignored. */
  end: number;
  /** The mark on the ruler, whatever `notes` is. Default "tint". */
  ruler?: RegionRulerMark;
  /** The mark on the notes, whatever `ruler` is. Default "fill". */
  notes?: RegionNotesMark;
  /** Any CSS color, for both marks; orange when omitted or not a color. */
  color?: string;
  /**
   * MIDI tracks whose notes to mark in the Tracks view (1-based). Omit to mark every
   * track, recordings included. The Roll view always marks its whole height.
   */
  tracks?: readonly number[];
};

/** A region that is known to be drawable: inside the piece, with its defaults filled in. */
export type Region = {
  start: number;
  end: number;
  ruler: RegionRulerMark;
  notes: RegionNotesMark;
  color: string;
  tracks?: readonly number[];
};

export type Span = { start: number; end: number };

export const DEFAULT_REGION_COLOR = "#f0642d";

/** Drop unusable regions and cut the rest to the piece. */
export function resolveRegions(
  sources: readonly RegionSource[],
  duration: number
): Region[] {
  return sources.flatMap((source): Region[] => {
    if (!Number.isFinite(source.start) || !Number.isFinite(source.end)) {
      return [];
    }
    if (source.end <= source.start) {
      return [];
    }
    const start = Math.max(0, source.start);
    const end = Math.min(duration, source.end);
    if (end <= start) {
      return [];
    }
    return [{
      start,
      end,
      ruler: parseRulerMark(source.ruler),
      notes: parseNotesMark(source.notes),
      color: source.color ?? DEFAULT_REGION_COLOR,
      // Rounded down like an audio track's beforeMidiTrack.
      tracks: source.tracks?.map((track) => Math.floor(track))
    }];
  });
}

export function parseRulerMark(value: string | null | undefined): RegionRulerMark {
  return RULER_MARKS.find((mark) => mark === value) ?? "tint";
}

export function parseNotesMark(value: string | null | undefined): RegionNotesMark {
  return NOTES_MARKS.find((mark) => mark === value) ?? "fill";
}

/** A start or end attribute in seconds; NaN, which resolveRegions drops, when missing or blank. */
export function parseRegionTime(value: string | null): number {
  return value === null || value.trim() === "" ? NaN : Number(value);
}

/** A tracks attribute such as "1,3"; undefined, for every track, when missing or blank. */
export function parseRegionTracks(value: string | null): number[] | undefined {
  if (value === null || value.trim() === "") {
    return undefined;
  }
  return value
    .split(",")
    .filter((item) => item.trim() !== "")
    .map(Number)
    .filter((track) => Number.isFinite(track));
}

/** Whether a region marks the notes in a lane of the Tracks view; index is 0-based within its kind. */
export function regionCoversLane(
  region: Pick<Region, "tracks">,
  lane: { kind: "audio" | "midi"; index: number }
): boolean {
  return (
    region.tracks === undefined ||
    (lane.kind === "midi" && region.tracks.includes(lane.index + 1))
  );
}

/** The union of spans, in order, with overlapping and touching ones joined. */
export function mergeSpans(spans: readonly Span[]): Span[] {
  const merged: Span[] = [];
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && span.start <= last.end) {
      last.end = Math.max(last.end, span.end);
    } else {
      merged.push({ start: span.start, end: span.end });
    }
  }
  return merged;
}

/** The parts of start–end that no span covers. */
export function spansOutside(spans: readonly Span[], start: number, end: number): Span[] {
  const outside: Span[] = [];
  let from = start;
  for (const span of mergeSpans(spans)) {
    outside.push({ start: from, end: Math.min(span.start, end) });
    from = Math.max(from, span.end);
  }
  outside.push({ start: from, end });
  return outside.filter((span) => span.end > span.start);
}

/**
 * Paint in a region's color. A canvas ignores a value it cannot read and keeps the
 * color before it, so the default goes first.
 */
export function setRegionColor(
  context: { fillStyle: unknown; strokeStyle: unknown },
  color: string
): void {
  context.fillStyle = DEFAULT_REGION_COLOR;
  context.fillStyle = color;
  context.strokeStyle = DEFAULT_REGION_COLOR;
  context.strokeStyle = color;
}

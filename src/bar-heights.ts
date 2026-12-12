/** Page-set heights of the top bar (heading and ruler) and the transport, in px. */
export const HEADING_HEIGHT_RANGE = [24, 64] as const;
export const TRANSPORT_HEIGHT_RANGE = [32, 96] as const;
/** Bar heights when neither the page nor the visitor set one; player.css matches them. */
export const DEFAULT_HEADING_HEIGHT = 36;
export const DEFAULT_TRANSPORT_HEIGHT = 48;

/** A bar height the page asked for, rounded into its range; undefined keeps the default. */
export function clampBarHeight(
  value: number | undefined,
  [min, max]: readonly [number, number]
): number | undefined {
  return value !== undefined && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : undefined;
}

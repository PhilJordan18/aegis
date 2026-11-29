/** Module patterns of the snap section, in scroll order; kept apart from snapScene so three.js stays lazy. */
export const PATTERN_IDS = ['t', 's', 'l', 'o', 'i'] as const
export type PatternId = (typeof PATTERN_IDS)[number]

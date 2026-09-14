/** Dev-only time presets (Appendix D §D.2). Fed to TV_FIXED_TIME. */
export const TIME_PRESETS = {
  preOpen: '2026-09-15T09:05:00+05:30',
  justOpened: '2026-09-15T09:16:00+05:30',
  midSession: '2026-09-15T12:30:00+05:30',
  beforeSquareoff: '2026-09-15T15:18:00+05:30',
  duringSquareoff: '2026-09-15T15:22:00+05:30',
  afterClose: '2026-09-15T17:00:00+05:30',
  weekend: '2026-09-19T11:00:00+05:30',
  holiday: '2026-10-20T11:00:00+05:30',
} as const;

export type TimePreset = keyof typeof TIME_PRESETS;

/** One limit: how much of it is used, in percent, and when its window ends. No end: no window is open. */
export type Limit = { used: number; endsAt?: number }

/** What /usage said, and when. */
export type Reading = { at: number; fiveHour?: Limit; week?: Limit }

/** A message at a step of use. `isClose`: at the current pace the limit is near. */
export type Note = { id: number; text: string; isClose: boolean }

/** The last step each limit reached in its window, so that it is said once. */
export type Step = { endsAt: number; step: number; at: number; used: number }
export type Steps = { fiveHour?: Step; week?: Step }

/** What all open sessions share, so that one run of /usage serves them all. */
export type Shared = {
  /** Nobody runs /usage before this time. */
  nextAt: number
  reading?: Reading
  /** Why the last run gave no limits. */
  problem?: string
  /** How many runs in a row gave no limits. */
  failures?: number
  steps?: Steps
  notes?: Note[]
}

declare module 'claude-code' {
  interface PluginState {
    'usage-watch': { rows: string[] }
  }
}

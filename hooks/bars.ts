import type { Limit, Reading } from '../types'
import { DAY, HOUR, MINUTE, span } from './time'

/** The limits, in the order they are drawn. */
export const LIMITS = [
  { key: 'fiveHour', label: '5h', length: 5 * HOUR },
  { key: 'week', label: 'week', length: 7 * DAY },
] as const

/** A reading this old gets its age written over the bars. */
export const STALE = 5 * MINUTE
/** And one this old isn't drawn any more. */
const TOO_OLD = HOUR

const CELLS = 10
const LABEL = 5
const PERCENT = 5

/** Every row is this wide, so that the bars line up. */
export const WIDTH = LABEL + CELLS + 1 + PERCENT

const share = (percent: number, of: number): number =>
  Math.min(of, Math.max(0, Math.round((percent / 100) * of)))

const cells = (used: number, count: number): string => {
  const full = share(used, count)
  return '█'.repeat(full) + '░'.repeat(count - full)
}

/**
 * Ten cells of use and a mark where the clock stands: cells filled past the mark are use
 * ahead of time. With no time to mark, an eleventh cell takes its place, so that the bar
 * is equally long.
 */
export function bar(used: number, gone?: number): string {
  if (gone === undefined) return cells(used, CELLS + 1)

  const drawn = cells(used, CELLS)
  const at = share(gone, CELLS)
  return `${drawn.slice(0, at)}┃${drawn.slice(at)}`
}

function row(label: string, length: number, limit: Limit, now: number): string {
  // Once a window has ended, what was used of it no longer counts.
  const isOpen = limit.endsAt !== undefined && limit.endsAt > now
  const used = limit.endsAt !== undefined && !isOpen ? 0 : limit.used
  const gone = isOpen ? (1 - (limit.endsAt! - now) / length) * 100 : undefined
  return label.padEnd(LABEL) + bar(used, gone) + `${Math.round(used)}%`.padStart(PERCENT)
}

/** The rows over the prompt: one for each limit, under the reading's age once it is old. */
export function rows(reading: Reading, now: number): string[] {
  const age = now - reading.at
  if (age >= TOO_OLD) return []

  const bars = LIMITS.flatMap(({ key, label, length }) => {
    const limit = reading[key]
    return limit ? [row(label, length, limit, now)] : []
  })
  return age >= STALE ? [`${span(age)} old`.padStart(WIDTH), ...bars] : bars
}

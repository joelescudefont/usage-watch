import type { Limit, Note, Reading, Shared, Step, Steps } from '../types'
import { LIMITS } from './bars'
import { MINUTE, span } from './time'

/**
 * Off: the bars only. On: a message in every open session each time a limit reaches a
 * step, and a desktop notification when it would be full within half an hour.
 */
export const NOTIFY: boolean = false

const STEPS = [10, 20, 30, 40, 50, 60, 70, 75, 80, 85, 90, 95]
const CLOSE = 30 * MINUTE
/** How many messages stay shared, for the sessions that haven't shown them yet. */
const KEPT = 4

function wording(label: string, length: number, limit: Limit & { endsAt: number }, now: number, last?: Step) {
  const left = limit.endsAt - now
  // The faster of two paces: since the window began, and since the step before this one.
  const overall = limit.used / Math.max(MINUTE, length - left)
  const lately = last && now > last.at ? (limit.used - last.used) / (now - last.at) : 0
  const full = Math.max(0, 100 - limit.used) / Math.max(overall, lately)

  const outlook = full < left ? `full in ${span(full)} at this pace` : 'lasts to the reset at this pace'
  return {
    text: `${label} at ${Math.round(limit.used)}% · ${outlook} · resets in ${span(left)}`,
    isClose: full < left && full < CLOSE,
  }
}

/** The steps reached with this reading, and the shared messages with any new ones added. */
export function addNotes(shared: Shared, reading: Reading): { steps: Steps; notes: Note[] } {
  const steps: Steps = {}
  const notes = [...(shared.notes ?? [])]

  for (const { key, label, length } of LIMITS) {
    const limit = reading[key]
    if (limit?.endsAt === undefined) continue

    // The end of a window can shift by seconds between answers; the next window ends much later.
    const before = shared.steps?.[key]
    const last = before && Math.abs(limit.endsAt - before.endsAt) < length / 2 ? before : undefined
    const step = STEPS.filter(s => limit.used >= s).pop() ?? 0

    if (last && step <= last.step) {
      steps[key] = last
      continue
    }
    steps[key] = { endsAt: limit.endsAt, step, at: reading.at, used: limit.used }
    if (step > 0) {
      const id = (notes[notes.length - 1]?.id ?? 0) + 1
      notes.push({ id, ...wording(label, length, { ...limit, endsAt: limit.endsAt }, reading.at, last) })
    }
  }
  return { steps, notes: notes.slice(-KEPT) }
}

import type { EngineInterface } from 'claude-code'

import type { Limit, Shared } from '../types'
import { NOTIFY, addNotes } from './notify'
import { DAY, MINUTE } from './time'

/**
 * Claude Code's own /usage, run on the side. No model is called, so it costs nothing, and
 * safe mode leaves every plugin out of it, this one included.
 */
const USAGE =
  'PATH="$PATH:$HOME/.local/bin:$HOME/.claude/local:/opt/homebrew/bin:/usr/local/bin" ' +
  'exec claude -p /usage --safe-mode --no-session-persistence --strict-mcp-config'

const KEY = 'shared'
/** One run every two minutes, for all the open sessions together. */
const EVERY = 2 * MINUTE
/** How long a session that is running it keeps the others from doing the same. */
const RUNNING = MINUTE

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Reads `resets Jan 8, 5:40pm (America/New_York)`, which is in this machine's own time. */
function resetIn(text: string, now: number): number | undefined {
  const found = /resets (?:([A-Z][a-z]{2}) (\d{1,2})(?:,| at) )?(\d{1,2})(?::(\d{2}))?(am|pm)/.exec(text)
  if (!found) return undefined

  const [, month, day, hour, minute, half] = found
  const at = new Date(now)
  if (month) at.setMonth(MONTHS.indexOf(month), Number(day))
  at.setHours((Number(hour) % 12) + (half === 'pm' ? 12 : 0), Number(minute ?? 0), 0, 0)

  // Neither the year nor, at times, the day is written: take the next one if this is long gone.
  if (month && at.getTime() < now - 180 * DAY) at.setFullYear(at.getFullYear() + 1)
  if (!month && at.getTime() < now - MINUTE) at.setDate(at.getDate() + 1)
  return at.getTime()
}

/**
 * Finds the two limits in what /usage prints:
 *
 *     Current session: 35% used · 1h 55m of 5h · resets Jan 8, 5:40pm (America/New_York)
 *     Current week (all models): 50% used · day 4 of 7 · resets Jan 12, 9am (America/New_York)
 *
 * Between two 5-hour windows the first line has no reset.
 */
export function readUsage(text: string, now: number): { fiveHour?: Limit; week?: Limit } {
  const limit = (line: RegExp): Limit | undefined => {
    const found = line.exec(text)
    if (!found) return undefined

    const endsAt = resetIn(found[2] ?? '', now)
    return { used: Number(found[1]), ...(endsAt === undefined ? {} : { endsAt }) }
  }
  const fiveHour = limit(/^Current session:\s*(\d+)% used(.*)$/m)
  const week = limit(/^Current week \(all models\):\s*(\d+)% used(.*)$/m)
  return { ...(fiveHour ? { fiveHour } : {}), ...(week ? { week } : {}) }
}

async function ask($: EngineInterface, now: number): Promise<{ fiveHour?: Limit; week?: Limit; problem?: string }> {
  try {
    const run = await $.process.run(['/bin/sh', '-c', USAGE], { timeoutMs: 30_000 })
    const limits = readUsage(run.stdout, now)
    if (limits.fiveHour || limits.week) return limits

    const said = `${run.stdout}\n${run.stderr}`.split('\n').find(line => line.trim() !== '')
    return { problem: `/usage shows no limits: ${(said ?? 'it printed nothing').trim().slice(0, 60)}` }
  } catch (error) {
    return { problem: `/usage didn't run: ${String(error).slice(0, 60)}` }
  }
}

/** What the sessions share now. */
export async function shared($: EngineInterface): Promise<Shared> {
  return ((await $.store.get(KEY)) as Shared | undefined) ?? { nextAt: 0 }
}

/** Runs /usage if that is due and no other session is at it, and shares what it says. True when it ran. */
export async function renew($: EngineInterface): Promise<boolean> {
  const held = await $.store.get(KEY, { isVersioned: true })
  const before = (held.value as Shared | undefined) ?? { nextAt: 0 }
  const now = await $.clock.now()
  if (now < before.nextAt) return false

  // When two sessions get here at once, the version lets only one of them write, and run it.
  const claim = await $.store.set(KEY, { ...before, nextAt: now + RUNNING }, { ifVersion: held.version })
  if (!claim.isSet) return false

  const { problem, ...limits } = await ask($, now)
  if (problem !== undefined) {
    await $.store.set(KEY, { ...before, problem, nextAt: now + EVERY })
    return true
  }

  const reading = { at: now, ...limits }
  const after: Shared = { nextAt: now + EVERY, reading, ...(NOTIFY ? addNotes(before, reading) : {}) }
  await $.store.set(KEY, after)

  // Every session shows the new messages; only the one that ran /usage notifies the desktop.
  const last = before.notes?.at(-1)?.id ?? 0
  for (const note of after.notes ?? []) {
    if (note.id > last && note.isClose) await $.ui.notify(note.text, { title: 'Claude usage' }).catch(() => undefined)
  }
  return true
}

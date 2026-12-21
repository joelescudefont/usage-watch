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
/** After a run that fails, one more try this soon: a laptop that has just woken up may not be online yet. */
const RETRY = 15_000
/** How /usage starts on a subscription, before its limits. */
const SUBSCRIPTION = 'using your subscription'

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

/** The lines with something in them. */
const filled = (text: string): string[] => text.split('\n').map(line => line.trim()).filter(line => line !== '')

async function ask($: EngineInterface, now: number): Promise<{ fiveHour?: Limit; week?: Limit; problem?: string }> {
  try {
    const run = await $.process.run(['/bin/sh', '-c', USAGE], { timeoutMs: 30_000 })
    const limits = readUsage(run.stdout, now)
    if (limits.fiveHour || limits.week) return limits

    // On a subscription /usage opens with a line saying so, and what follows is about this
    // machine's sessions: neither says why the limits are missing, so neither is quoted. What
    // comes before that line, or on stderr, such as "Please run /login", is.
    const out = filled(run.stdout)
    const opening = out.findIndex(line => line.includes(SUBSCRIPTION))
    const said = [...(opening === -1 ? out : out.slice(0, opening)), ...filled(run.stderr)][0]
    if (said !== undefined) return { problem: `/usage shows no limits: ${said.slice(0, 60)}` }
    return { problem: opening === -1 ? '/usage shows no limits: it printed nothing' : '/usage shows no limits' }
  } catch (error) {
    return { problem: `/usage didn't run: ${String(error).slice(0, 60)}` }
  }
}

/**
 * Whether nobody ran /usage for over two minutes past when the next run was due, as when the
 * laptop slept or no session was open.
 */
const isBreak = (state: Shared, now: number): boolean => now - state.nextAt > EVERY

/**
 * Whether the problem stored is worth a line under the prompt: two runs in a row failed,
 * since the last break. One from before it waits for the next run.
 */
export const isConfirmed = (state: Shared, now: number): boolean =>
  state.problem !== undefined && (state.failures ?? 0) >= 2 && !isBreak(state, now)

/**
 * What a run starts from: after a break the runs that failed before it no longer count, and
 * their problem goes as the run is claimed, so that no session shows it meanwhile.
 */
export function afterBreak(state: Shared, now: number): Shared {
  if (!isBreak(state, now)) return state
  const { problem: _problem, failures: _failures, ...rest } = state
  return rest
}

/** What the sessions share now. */
export async function shared($: EngineInterface): Promise<Shared> {
  return ((await $.store.get(KEY)) as Shared | undefined) ?? { nextAt: 0 }
}

/** Runs /usage if that is due and no other session is at it, and shares what it says. True when it ran. */
export async function renew($: EngineInterface): Promise<boolean> {
  const held = await $.store.get(KEY, { isVersioned: true })
  const stored = (held.value as Shared | undefined) ?? { nextAt: 0 }
  const now = await $.clock.now()
  if (now < stored.nextAt) return false

  const before = afterBreak(stored, now)

  // When two sessions get here at once, the version lets only one of them write, and run it.
  const claim = await $.store.set(KEY, { ...before, nextAt: now + RUNNING }, { ifVersion: held.version })
  if (!claim.isSet) return false

  const { problem, ...limits } = await ask($, now)
  if (problem !== undefined) {
    // A run that took over two minutes spanned a break itself: its failure starts the count over.
    const ended = await $.clock.now()
    const failures = (ended - now > EVERY ? 0 : (before.failures ?? 0)) + 1
    // The wait counts from when the run ended: one that hangs takes its whole 30 seconds.
    await $.store.set(KEY, { ...before, problem, failures, nextAt: ended + (failures === 1 ? RETRY : EVERY) })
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

import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { WIDTH, bar, rows } from '../hooks/bars'
import { addNotes } from '../hooks/notify'
import { afterBreak, isConfirmed, readUsage } from '../hooks/usage'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const NOW = Date.parse('2026-12-20T12:00:00Z')

/** A time the way /usage writes it: `Jan 8, 5:40pm (America/New_York)`. */
function when(ms: number): string {
  const d = new Date(ms)
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]
  const minutes = d.getMinutes() === 0 ? '' : `:${String(d.getMinutes()).padStart(2, '0')}`
  return `${month} ${d.getDate()}, ${d.getHours() % 12 || 12}${minutes}${d.getHours() < 12 ? 'am' : 'pm'} (Here/There)`
}

// 2 of 5 hours gone, and 2.5 of 7 days.
const WEEK = `Current week (all models): 29% used · day 3 of 7 · resets ${when(NOW + 108 * HOUR)}`
const USAGE = `You are using your subscription\n\nCurrent session: 63% used · 2h 0m of 5h · resets ${when(NOW + 3 * HOUR)}\n${WEEK}\nCurrent week (Fable): 7% used\n`
const BARS = ['5h   ████┃██░░░░  63%', 'week ███░┃░░░░░░  29%']
/** How /usage opens on a subscription. */
const OPENING = 'You are currently using your subscription to power your Claude Code usage'

const printed = (stdout: string, stderr = '', exitCode = 0) => ({ stdout, stderr, exitCode })
/** How Claude Code keeps a background session from running anything until its folder is trusted. */
const REFUSED = { deny: 'refused until the folder is trusted' }

/** Stands for Claude Code beneath the mod, and keeps what the mod asks of it. */
function engine(on: On, { usage = () => printed(USAGE), stored = {}, takes = () => 0 }: any = {}) {
  const clock = mock.clock(on, { now: NOW })
  const seen: any = { runs: [], status: undefined, said: [], line: undefined }
  // What the sessions share, which a test can read, and change as another session would.
  const store: any = { shared: stored.shared, version: 1 }
  on('store.get', () => ({ value: store.shared, version: store.version }))
  on('store.set', (_: any, e: any) => {
    if (e.ifVersion !== undefined && e.ifVersion !== store.version) return { value: { isSet: false, version: store.version } }
    store.shared = e.value
    return { value: { isSet: true, version: ++store.version } }
  })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('process.run', async (_: any, e: any) => {
    seen.runs.push(e)
    const n = seen.runs.length
    // A run that takes a while lets the clock move on before it answers.
    if (takes(n) > 0) await clock.advance(takes(n))
    const answer = usage(n)
    return answer.deny === undefined ? { value: answer } : answer
  })
  on('ui.status', (_: any, e: any) => {
    seen.status = e.text || undefined
    if (e.text) seen.said.push(e.text)
    return { value: undefined }
  })
  on('ui.toast', (_: any, e: any) => {
    seen.line = e.text || undefined
    seen.lines = (seen.lines ?? 0) + 1
    return { value: undefined }
  })
  return { clock, seen, store }
}

const start = ($: any, isInteractive = true) => $.session.start({ cwd: '/', surface: 'terminal', isInteractive })

/** What floats over the prompt, as a person reads it. */
async function drawn($: any, props = {}) {
  const ui = await $.ui.mount({
    plugin: 'usage-watch',
    component: 'BesidePrompt',
    surface: 'terminal',
    props: { maxColumns: 0, floatRows: 20, floatColumns: 110, isWorking: false, view: { isScrolledBack: false }, ...props },
  })
  const texts = await ui.findAll({ type: 'Text' })
  const lines = texts.map((t: any) => ({
    text: t.text.replaceAll('\u00a0', ' ').slice(1, -1),
    isDim: t.props.dimColor === true,
    isSolid: !t.text.includes(' '),
    hasBlanks: t.text.startsWith('\u00a0') && t.text.endsWith('\u00a0'),
  }))
  await ui.unmount()
  return lines
}
const textsOf = (lines: any[]) => lines.map(l => l.text)

test('a bar is eleven columns, with or without the mark', () => {
  expect(bar(0)).toBe('░░░░░░░░░░░')
  expect(bar(0, 0)).toBe('┃░░░░░░░░░░')
  expect(bar(29, 36)).toBe('███░┃░░░░░░')
  expect(bar(100)).toBe('███████████')
  expect(bar(100, 100)).toBe('██████████┃')
  for (const used of [-5, 0, 3, 50, 99, 140]) for (const gone of [undefined, -1, 0, 49, 100, 130]) expect(bar(used, gone).length).toBe(11)
})

test('rows line up, between windows and with an old reading too', () => {
  const week = { used: 29, endsAt: NOW + 108 * HOUR }
  const cases = {
    'no window open': { at: NOW, fiveHour: { used: 0 }, week },
    'just opened': { at: NOW, fiveHour: { used: 0, endsAt: NOW + 5 * HOUR - 1000 }, week },
    'ended since': { at: NOW, fiveHour: { used: 90, endsAt: NOW }, week },
  }
  expect(rows(cases['no window open'], NOW)[0]).toBe('5h   ░░░░░░░░░░░   0%')
  expect(rows(cases['just opened'], NOW)[0]).toBe('5h   ┃░░░░░░░░░░   0%')
  expect(rows(cases['ended since'], NOW)[0]).toBe('5h   ░░░░░░░░░░░   0%')
  for (const reading of Object.values(cases)) {
    const old = rows(reading, NOW + 7 * MINUTE)
    expect(old[0]).toBe('7 min old'.padStart(WIDTH))
    for (const row of old) expect(row.length).toBe(WIDTH)
  }
})

test('the limits are read from what /usage prints', () => {
  const week = { used: 29, endsAt: NOW + 108 * HOUR }
  const read = (session: string) => readUsage(`${session}\n${WEEK}\n`, NOW)
  expect(readUsage(USAGE, NOW)).toEqual({ fiveHour: { used: 63, endsAt: NOW + 3 * HOUR }, week })
  expect(read(`Current session: 0% used · resets ${when(NOW + 5 * HOUR)}`)).toEqual({ fiveHour: { used: 0, endsAt: NOW + 5 * HOUR }, week })
  expect(read('Current session: 0% used')).toEqual({ fiveHour: { used: 0 }, week })
  expect(read(`Current session: 9% used · resets ${when(NOW + 3 * HOUR).replace(',', ' at')}`).fiveHour).toEqual({ used: 9, endsAt: NOW + 3 * HOUR })
  expect(readUsage('Session cost: $0.12', NOW)).toEqual({})
})

test('a plan with no 5-hour limit, as Ultra, shows the week alone', () => {
  const limits = readUsage(`You are using your subscription\n\n${WEEK}\n`, NOW)
  expect(limits).toEqual({ week: { used: 29, endsAt: NOW + 108 * HOUR } })
  expect(rows({ at: NOW, ...limits }, NOW)).toEqual([BARS[1]])
})

test('a reset after New Year is in the next year', () => {
  const now = new Date(2026, 11, 30, 10).getTime()
  const week = readUsage('Current week (all models): 5% used · day 1 of 7 · resets Jan 5, 9:30am (Here/There)', now).week
  expect(week?.endsAt).toBe(new Date(2027, 0, 5, 9, 30).getTime())
})

test('both bars float over the prompt, grey, from one run of /usage every two minutes', async ($, on) => {
  const { clock, seen } = engine(on)
  await start($)
  await clock.advance(10)

  const lines = await drawn($)
  expect(textsOf(lines)).toEqual(BARS)
  expect(lines.every((l: any) => l.isDim && l.isSolid && l.hasBlanks)).toBe(true)
  await clock.advance(MINUTE)
  expect(seen.runs.length).toBe(1)
  await clock.advance(MINUTE + 15_000)
  expect(seen.runs.length).toBe(2)
  expect(seen.status).toBe(undefined)
  expect(seen.line).toBe(undefined)
})

test("another session's reading is drawn without running /usage", async ($, on) => {
  const reading = { at: NOW - MINUTE, fiveHour: { used: 63, endsAt: NOW + 3 * HOUR }, week: { used: 29, endsAt: NOW + 108 * HOUR } }
  const { clock, seen } = engine(on, { stored: { shared: { nextAt: NOW + MINUTE, reading } } })
  await start($)
  await clock.advance(10)
  expect(textsOf(await drawn($))).toEqual(BARS)
  expect(seen.runs.length).toBe(0)
})

test('a run that fails is news only once the reading is old', async ($, on) => {
  const { clock, seen } = engine(on, { usage: (n: number) => (n === 1 ? printed(USAGE) : printed('', 'Please run /login\n', 1)) })
  await start($)
  await clock.advance(10)
  await drawn($)
  await clock.advance(3 * MINUTE)
  // The one at two minutes failed, and so did the try 15 seconds later.
  expect(seen.runs.length).toBe(3)
  expect(seen.status).toBe(undefined)
  expect(textsOf(await drawn($))).toEqual(BARS)

  await clock.advance(3 * MINUTE)
  expect(seen.status).toBe('/usage shows no limits: Please run /login')
  expect(textsOf(await drawn($))[0].trim()).toBe('6 min old')
})

test('after an hour without a new reading the bars go, and the reason stays', async ($, on) => {
  const { clock, seen } = engine(on, { usage: (n: number) => printed(n === 1 ? USAGE : 'Session cost: $0.12\n') })
  await start($)
  await clock.advance(10)
  await drawn($)
  await clock.advance(59 * MINUTE)
  expect((await drawn($)).length).toBe(3)

  await clock.advance(2 * MINUTE)
  expect((await drawn($)).length).toBe(0)
  expect(seen.line).toBe(undefined)
  expect(seen.status).toBe('/usage shows no limits: Session cost: $0.12')
})

test('on an API key it says there are no limits, and draws nothing', async ($, on) => {
  const { clock, seen } = engine(on, { usage: () => printed('Session cost: $0.12\n') })
  await start($)
  await clock.advance(20_000)
  expect(seen.status).toBe('/usage shows no limits: Session cost: $0.12')
  expect((await drawn($)).length).toBe(0)
})

test('a laptop that wakes up offline shows no warning, and the next try, 15 to 20 seconds later, brings the bars', async ($, on) => {
  const old = { at: NOW - 10 * HOUR, fiveHour: { used: 40, endsAt: NOW - 8 * HOUR }, week: { used: 29, endsAt: NOW + 108 * HOUR } }
  const { clock, seen } = engine(on, {
    stored: { shared: { nextAt: NOW - 10 * HOUR + 2 * MINUTE, reading: old } },
    usage: (n: number) => printed(n === 1 ? `${OPENING}\n` : USAGE),
  })
  await start($)
  await clock.advance(10)
  expect(seen.runs.length).toBe(1)
  expect((await drawn($)).length).toBe(0)

  await clock.advance(20_000)
  expect(seen.runs.length).toBe(2)
  expect(textsOf(await drawn($))).toEqual(BARS)
  expect(seen.said).toEqual([])
})

test("when /usage shows only its first line, the line under the prompt doesn't quote it, nor what follows", async ($, on) => {
  const { clock, seen } = engine(on, { usage: () => printed(`${OPENING}\n\nWhat's contributing to your usage?\nLast 24h · 12 requests\n`) })
  await start($)
  await clock.advance(10)
  expect(seen.status).toBe(undefined)
  await clock.advance(20_000)
  expect(seen.status).toBe('/usage shows no limits')
  expect(seen.runs.length).toBe(2)
  await clock.advance(MINUTE)
  expect(seen.runs.length).toBe(2)
})

test('what /usage prints before its first line is quoted', async ($, on) => {
  const { clock, seen } = engine(on, { usage: () => printed(`Warning: no answer from the server\n${OPENING}\n`) })
  await start($)
  await clock.advance(20_010)
  expect(seen.status).toBe('/usage shows no limits: Warning: no answer from the server')
})

test('after a run that hangs, the next try waits 15 seconds from when it ended', async ($, on) => {
  const { clock, seen } = engine(on, { usage: (n: number) => printed(n === 1 ? `${OPENING}\n` : USAGE), takes: (n: number) => (n === 1 ? 30_000 : 0) })
  await start($)
  await clock.advance(40_000)
  expect(seen.runs.length).toBe(1)
  await clock.advance(10_000)
  expect(seen.runs.length).toBe(2)
  expect(seen.said).toEqual([])
})

test('after a long break, an earlier outage leaves the quick retry and the silence as they were', async ($, on) => {
  const old = { at: NOW - 10 * HOUR, week: { used: 29, endsAt: NOW + 108 * HOUR } }
  const { clock, seen } = engine(on, {
    stored: { shared: { nextAt: NOW - 9 * HOUR, reading: old, problem: '/usage shows no limits', failures: 2 } },
    usage: (n: number) => printed(n === 1 ? `${OPENING}\n` : USAGE),
  })
  await start($)
  await clock.advance(10)
  expect(seen.runs.length).toBe(1)
  expect(seen.status).toBe(undefined)
  await clock.advance(20_000)
  expect(seen.runs.length).toBe(2)
  expect(textsOf(await drawn($))).toEqual(BARS)
  expect(seen.said).toEqual([])
})

test('after a break, the runs that failed before it no longer count, even while the next one runs', () => {
  const state = { nextAt: NOW - 9 * HOUR, problem: '/usage shows no limits', failures: 2 }
  expect(afterBreak(state, NOW)).toEqual({ nextAt: NOW - 9 * HOUR })
  expect(afterBreak(state, NOW - 9 * HOUR + MINUTE)).toBe(state)
  // What another session reads once the run is claimed.
  expect(isConfirmed({ ...afterBreak(state, NOW), nextAt: NOW + MINUTE }, NOW)).toBe(false)
  expect(isConfirmed({ ...state, nextAt: NOW + MINUTE }, NOW)).toBe(true)
})

test('a run that spans a sleep is a first failure, not a second', async ($, on) => {
  const { clock, seen } = engine(on, {
    usage: (n: number) => printed(n <= 2 ? `${OPENING}\n` : USAGE),
    takes: (n: number) => (n === 2 ? 3 * HOUR : 0),
  })
  await start($)
  await clock.advance(10)
  await clock.advance(20_000)
  expect(seen.runs.length).toBe(2)
  await clock.advance(3 * HOUR)
  expect(seen.said).toEqual([])
  await clock.advance(20_000)
  // The window of the 5h bar ended during the sleep, so it shows 0%.
  expect(seen.runs.length).toBe(3)
  expect((await drawn($)).length).toBe(2)
  expect(seen.said).toEqual([])
})

test("a session that isn't let run /usage hands the turn back as it was, and sits out", async ($, on) => {
  const shared = { nextAt: NOW - 1000, reading: { at: NOW - 2 * MINUTE, week: { used: 29, endsAt: NOW + 108 * HOUR } }, problem: '/usage shows no limits', failures: 1 }
  const { clock, seen, store } = engine(on, { stored: { shared }, usage: () => REFUSED })
  await start($)
  await clock.advance(10)
  expect(seen.runs.length).toBe(1)
  expect(store.shared).toEqual(shared)
  await clock.advance(10_000)
  expect(seen.runs.length).toBe(1)
})

test('when another session takes over from it, its reading is drawn and nothing is said', async ($, on) => {
  const { clock, seen, store } = engine(on, { usage: () => REFUSED })
  await start($)
  await clock.advance(10)
  const reading = { at: NOW + 3000, fiveHour: { used: 63, endsAt: NOW + 3 * HOUR }, week: { used: 29, endsAt: NOW + 108 * HOUR } }
  Object.assign(store, { shared: { nextAt: NOW + 2 * MINUTE, reading }, version: store.version + 1 })
  await clock.advance(MINUTE)
  expect(textsOf(await drawn($))).toEqual(BARS)
  expect(seen.runs.length).toBe(1)

  // With the other one gone, its count starts over: a first time, and a second 15 seconds later.
  await clock.advance(MINUTE + 25_000)
  expect(seen.runs.length).toBe(3)
  expect(seen.said).toEqual([])
})

test('a run of another session that failed starts the count over too', async ($, on) => {
  const { clock, seen, store } = engine(on, { usage: () => REFUSED })
  await start($)
  await clock.advance(10)
  Object.assign(store, { shared: { nextAt: NOW + MINUTE, problem: 'Please run /login', failures: 1 }, version: store.version + 1 })
  await clock.advance(MINUTE + 5000)
  expect(seen.runs.length).toBe(2)
  expect(seen.status).toBe(undefined)
  await clock.advance(20_000)
  expect(seen.runs.length).toBe(3)
  expect(seen.status).toBe("/usage can't run: this folder isn't trusted")
})

test('that no session may run /usage is said rather than what an earlier run gave', async ($, on) => {
  const shared = { nextAt: NOW, problem: '/usage shows no limits: Please run /login', failures: 2 }
  const { clock, seen } = engine(on, { stored: { shared }, usage: () => REFUSED })
  await start($)
  await clock.advance(10)
  expect(seen.status).toBe('/usage shows no limits: Please run /login')
  await clock.advance(20_000)
  expect(seen.status).toBe("/usage can't run: this folder isn't trusted")
})

test('a refusal that comes late is still one, and the others get their 15 seconds from then', async ($, on) => {
  const { clock, seen, store } = engine(on, { usage: () => REFUSED, takes: (n: number) => (n === 1 ? 40_000 : 0) })
  await start($)
  await clock.advance(40_010)
  expect(store.shared.failures).toBe(undefined)
  await clock.advance(10_000)
  expect(seen.runs.length).toBe(1)
  await clock.advance(10_000)
  expect(seen.runs.length).toBe(2)
})

test('the turn is handed back even if its version has changed with no write', async ($, on) => {
  const { clock, store } = engine(on, {
    stored: { shared: { nextAt: NOW - 1000 } },
    usage: () => {
      store.version += 1
      return REFUSED
    },
  })
  await start($)
  await clock.advance(10)
  expect(store.shared).toEqual({ nextAt: NOW - 1000 })
})

test('a turn that another session has taken meanwhile is not handed back', async ($, on) => {
  const taken = { nextAt: NOW + 3 * MINUTE, reading: { at: NOW + MINUTE, week: { used: 29, endsAt: NOW + 108 * HOUR } } }
  const { clock, store } = engine(on, {
    usage: () => {
      Object.assign(store, { shared: taken, version: store.version + 1 })
      return REFUSED
    },
  })
  await start($)
  await clock.advance(10)
  expect(store.shared).toEqual(taken)
})

test('when no session may run /usage, the line under the prompt says so until one may', async ($, on) => {
  const { clock, seen } = engine(on, { usage: (n: number) => (n <= 3 ? REFUSED : printed(USAGE)) })
  await start($)
  await clock.advance(10)
  expect(seen.runs.length).toBe(1)
  expect(seen.status).toBe(undefined)
  await clock.advance(20_000)
  expect(seen.runs.length).toBe(2)
  expect(seen.status).toBe("/usage can't run: this folder isn't trusted")

  await clock.advance(2 * MINUTE)
  expect(seen.runs.length).toBe(3)
  expect(seen.said.length).toBe(1)
  await clock.advance(2 * MINUTE + 10_000)
  expect(seen.runs.length).toBe(4)
  expect(seen.status).toBe(undefined)
  expect(textsOf(await drawn($))).toEqual(BARS)
})

test('a run that takes too long is a failure for all the sessions', async ($, on) => {
  // 29 seconds and not 30, as when the clock is set back while it runs.
  const { clock, seen, store } = engine(on, { usage: () => ({ deny: 'still running after 30 seconds' }), takes: () => 29_000 })
  await start($)
  await clock.advance(29_010)
  expect(seen.runs.length).toBe(1)
  expect(store.shared.failures).toBe(1)
})

test('any other reason it never started is given without the name of the mod', async ($, on) => {
  const { clock, seen } = engine(on, { usage: () => ({ deny: 'no such program' }) })
  await start($)
  await clock.advance(20_010)
  expect(seen.status).toStartWith("/usage didn't run: ")
  expect(seen.status).toContain('no such program')
  expect(seen.status).not.toContain('usage-watch')
})

test('scrolled back, or in a small window, nothing floats', async ($, on) => {
  const { clock } = engine(on)
  await start($)
  await clock.advance(10)
  expect((await drawn($, { view: { isScrolledBack: true } })).length).toBe(0)
  expect((await drawn($, { floatColumns: 20 })).length).toBe(0)
  expect((await drawn($, { floatRows: 1 })).length).toBe(0)
  // A row, its blank on each side, and the column left free at the right: as wide as before.
  expect((await drawn($, { floatColumns: WIDTH + 2 })).length).toBe(0)
  expect((await drawn($, { floatColumns: WIDTH + 3 })).length).toBe(2)
})

test('outside fullscreen both bars go on one line under the prompt', async ($, on) => {
  const { clock, seen } = engine(on)
  await start($)
  await clock.advance(10)
  expect(seen.line).toBe('5h ████┃██░░░░ 63% · week ███░┃░░░░░░ 29%')

  // It stays a minute, so once more in that time is enough.
  await clock.advance(MINUTE)
  expect(seen.lines).toBe(2)
})

test('the desktop app gets no bars', async ($, on) => {
  const { clock } = engine(on)
  await start($)
  await clock.advance(10)
  const ui = await $.ui.mount({
    plugin: 'usage-watch',
    component: 'BesidePrompt',
    surface: 'desktop',
    props: { maxColumns: 40, floatRows: 20, floatColumns: 110, isWorking: false, view: { isScrolledBack: false } },
  })
  expect((await ui.findAll({ type: 'Text' })).length).toBe(0)
  await ui.unmount()
})

test('a session nobody types in does nothing', async ($, on) => {
  const { clock, seen } = engine(on)
  await start($, false)
  await clock.advance(5 * MINUTE)
  expect(seen.runs.length).toBe(0)
})

test('a message says each step once, with the pace', () => {
  const reading = (used: number, at: number) => ({ at, fiveHour: { used, endsAt: NOW + 3 * HOUR } })
  const first = addNotes({ nextAt: 0 }, reading(43, NOW))
  expect(first.notes).toEqual([{ id: 1, text: '5h at 43% · full in 2 h 39 min at this pace · resets in 3 h', isClose: false }])

  const same = addNotes({ nextAt: 0, ...first }, reading(45, NOW + 2 * MINUTE))
  expect(same.notes.length).toBe(1)

  // 38 points in 10 minutes: 5 more minutes to the limit.
  const burst = addNotes({ nextAt: 0, ...same }, reading(81, NOW + 10 * MINUTE))
  expect(burst.notes[1]).toEqual({ id: 2, text: '5h at 81% · full in 5 min at this pace · resets in 2 h 50 min', isClose: true })

  const slow = addNotes({ nextAt: 0 }, reading(12, NOW))
  expect(slow.notes[0]?.text).toBe('5h at 12% · lasts to the reset at this pace · resets in 3 h')
})

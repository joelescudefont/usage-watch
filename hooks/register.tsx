// usage-watch: two grey bars over the prompt, the 5-hour limit over the weekly one.
//
// Every 5 seconds each open session draws the reading they all share, and every two
// minutes one of them renews it (usage.ts). The bars float over the last lines of the
// conversation, at the right, and take no room from it or from the prompt.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { STALE, WIDTH, rows } from './bars'
import { NOTIFY } from './notify'
import { isConfirmed, refused, renew, shared } from './usage'

const shown = atom({ plugin: 'usage-watch', key: 'rows' } as const, [])

const TICK = 5_000
/**
 * Columns left free at the right, after a row's blank: the text ends two columns in, where
 * Claude Code's own notices end too.
 */
const MARGIN = 1
/** How long the one-line version stays up unless it is sent again. */
const LINE_STAYS = 60_000

/**
 * A plain blank lets the conversation behind it show through; a no-break space doesn't. One
 * more on each side keeps what is behind away from the text.
 */
const solid = (line: string): string => ` ${line} `.replaceAll(' ', '\u00a0')
/** Columns a row takes on screen, with its blank on each side. */
const DRAWN = WIDTH + 2

/** Whether the terminal has given the bars room to float: in fullscreen, and wide enough. */
let hasRoom = false
let isFirst = true
let isBusy = false
/** What was last sent for under the prompt: the one-line version, and why there is no new reading. */
let line: { text?: string; at: number } = { at: 0 }
let reason: string | undefined
let lastNote = 0

/** Writes why there is no new reading under the prompt, or takes it away. Claude Code puts the mod's name before it. */
function say($: EngineInterface, text: string | undefined) {
  if (text !== reason) $.ui.status(text)
  reason = text
}

async function draw($: EngineInterface) {
  const state = await shared($)
  const { reading, problem, notes = [] } = state
  const now = await $.clock.now()
  const lines = reading ? rows(reading, now) : []
  const before = await read($, shown)
  if (lines.join() !== before.join()) await update($, shown, () => lines)

  // One run that fails is no news, as the next try comes 15 seconds later. Two in a row are,
  // once the reading is old. So is a session that may not run it, when no other takes over.
  const isOld = !reading || now - reading.at >= STALE
  say($, isOld ? (refused(state) ?? (isConfirmed(state, now) ? problem : undefined)) : undefined)

  // Where nothing can float, both bars go on one line under the prompt. The first time
  // around, the terminal hasn't said yet.
  const needsLine = !hasRoom && !isFirst && lines.length > 0
  const text = needsLine ? lines.map(row => row.trim().replace(/ +/g, ' ')).join(' · ') : undefined
  if (text !== line.text || (text && now - line.at >= LINE_STAYS / 2)) {
    $.ui.toast(text, { place: 'bar', key: 'bars', timeoutMs: LINE_STAYS, priority: 'low' })
    line = { text, at: now }
  }

  if (NOTIFY) {
    for (const note of notes) {
      if (!isFirst && note.id > lastNote) $.ui.toast(note.text, { timeoutMs: note.isClose ? 20_000 : 8_000 })
    }
    lastNote = notes.at(-1)?.id ?? 0
  }
  isFirst = false
}

async function tick($: EngineInterface) {
  if (isBusy) return
  isBusy = true
  try {
    await draw($)
    if (await renew($)) await draw($)
  } catch (error) {
    say($, String(error).slice(0, 80))
  } finally {
    isBusy = false
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    if (e.isInteractive) {
      $.clock.after(1, () => void tick($))
      $.clock.every(TICK, () => void tick($))
    }
    return started
  })

  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    const lines = await read($, shown)
    const { floatColumns, floatRows, view } = e.props
    hasRoom = e.surface === 'terminal' && floatColumns >= DRAWN + MARGIN && floatRows >= Math.max(2, lines.length)
    if (!hasRoom || view.isScrolledBack || lines.length === 0) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box width={0}>
        <Box position="absolute" anchor="above" right={MARGIN} flexDirection="column">
          {lines.map(line => (
            <Text dimColor>{solid(line)}</Text>
          ))}
        </Box>
      </Box>
    )
  })
}

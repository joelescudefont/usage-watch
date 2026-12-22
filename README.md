# usage-watch

```
                                                         5h   ███████┃█░░  80%
                                                         week ██░┃░░░░░░░  20%

────────────────────────────────────────────────────────────── Claude Code CLI ─
❯
────────────────────────────────────────────────────────────────────────────────
```

Your Claude Code CLI `/usage`, always in view: two minimal bars above the prompt, for the 5-hour and weekly limits.

- **The bar** is how much you've used.
- **The mark `┃`** is how much of the time has gone. Past it, like the 5h bar above, you're using your limit faster than time passes.
- **Grey on purpose.** The bars float at the right, over the last lines of the conversation, and take no room from it.

With no 5-hour window open there's no mark. The numbers stay fresh in a session you aren't using, because one of your open sessions runs `/usage` every two minutes for all of them.

## Install

In the Claude Code CLI:

```
/plugin install usage-watch --marketplace joelescudefont/usage-watch
```

Answer `y` to add the marketplace, then pick a scope.

To remove it:

```
/plugin uninstall usage-watch@joelescudefont
```

## What you need

- A Claude subscription: Pro, Max or Ultra. Ultra has no 5-hour limit, so only the weekly bar should show there (not tested on an Ultra account yet). An API key has no limits to show.
- The Claude Code CLI on macOS or Linux, with mods (2.1.287 or later). Tested on Ubuntu with 2.1.353. The desktop app doesn't show the bars.
- Fullscreen rendering (`"tui": "fullscreen"` in your settings) for the two rows. Without it, both bars share one line under the prompt.

## What it does on your machine

- **Runs** `claude -p /usage` every two minutes while a session is open.
- **Costs** nothing, no model is called.
- **Keeps** the last reading in Claude Code's own plugin store, so that your sessions share it.
- **Sends** nothing itself. `/usage` asks Anthropic for your numbers, as it does when you type it.
- **Reads** none of your files or conversations.

If the reading gets more than five minutes old, its age shows over the bars, and a line under the prompt says why. After an hour without a new one, the bars go and only that line stays.

In a background session, Claude Code lets a mod run a program only once the folder is trusted. A session that can't run `/usage` leaves it to your other sessions. If none of them can, the line says so.

## Notifications

There is code for a message at each step of use, with the pace, and for a desktop notification when a limit is less than half an hour away. It's switched off. To try it, set `NOTIFY` to `true` in `hooks/notify.ts` in a copy of your own.

## Pairs well with

[context-watch](https://github.com/joelescudefont/context-watch): your `/context` as one minimal bar under the prompt.

## License

MIT

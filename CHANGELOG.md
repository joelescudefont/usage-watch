# Changelog

## 2.0.4 - 2026-12-22

- A session that Claude Code doesn't let run `/usage`, such as a background session in a folder that isn't trusted, now leaves it to your other sessions. Before, it could stop the bars in all of them.
- When none of your open sessions may run it, the line under the prompt says so.
- The reason a check didn't run no longer starts with the mod's name.

## 2.0.3 - 2026-12-21

- A blank after the percentage too, like the one before the name, so a shaded line of the conversation behind the bars no longer touches the numbers.

## 2.0.2 - 2026-12-21

- A check of `/usage` that fails is tried again 15 seconds later, and the line under the prompt says why only if that fails too. Waking the laptop before the Wi-Fi is back no longer shows a warning.
- That line names the mod once.
- When `/usage` shows no limits and nothing about why, the line says just that.

## 2.0.1 - 2026-12-20

- After an hour without a new reading, the bars go and only the line saying why stays.
- Also looks for `claude` in `~/.claude/local`.

## 2.0.0 - 2026-12-20

- First public version: two grey bars above the prompt for the 5-hour and weekly limits, each with a mark for the time gone, from one `/usage` reading every two minutes shared by all open sessions.

# hud

A Claude Code mod for using Claude Code from a phone (formerly `pinned-header`, with the
`quick-keys` tap buttons built in).

- **Header** under the prompt: an animated mascot, a ready/working spark, a short job title,
  your user, home folder and tmux session name, the working folder, and usage figures
  (tokens, 5-hour limit, cost in euros).
- **Menu** (the `│ ••• │` button at the right of the bottom line): version, colour (8 choices),
  title (auto or typed with `/title`), Arts (files, pages and code blocks of the session, with
  Copy), **⌨ Keys** (tap buttons on or off, remembered), compact and stop.
- **Tap buttons** in the header's right corner, shown only when useful:
  - while typing: `◀ ▶` (cursor; quick taps go further) and `« »` (word jump); `more` flips
    to `⌫ Clear` and `⏎ Send`. The draft's last rows wrap before the buttons.
  - Claude Code proposes a prompt (dim text): `⏎ Send` sends it as is.
  - a reply with a code block: `Copy` copies the first one.
  - a running turn: `■ Stop`.
  - a question with options: one number per option, `⌨` to type your own, `✓` for multi-select.
  - a permission question: Yes / No (unless a security plugin answers first).

`/keys` shows the tap buttons' settings; change them with `/config hud.<setting>=<value>`
(placement, headerOffset, headerRows, wrapText, wrapRows, wrapAdjust, size,
permissionButtons, questionButtons, waitMinutes).

Unofficial community mod; not made or endorsed by Anthropic.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install hud --marketplace cavadji/pinned-header
```

From a shell:

```
claude plugin install hud --marketplace cavadji/pinned-header
```

Coming from `pinned-header`: uninstall it first (`claude plugin uninstall pinned-header@pinned-header`),
then remove its marketplace (`claude plugin marketplace remove pinned-header`) and add this one again.

## What it does with your data

- Shortens your home folder to `~` in the path it shows.
- Network and model use, so you know before installing:
  - it asks a small model (Haiku, on your own Claude account) to name the session's job from your recent
    prompts, and to spot when a reply asks you to do something;
  - it fetches the European Central Bank's public daily exchange rate to show cost in euros.
- It stores nothing outside Claude Code's own plugin state.

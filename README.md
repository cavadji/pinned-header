# pinned-header

A Claude Code mod that keeps an animated mascot header under the prompt: a ready/working spark, a short job
title, your user and working folder, and usage figures (tokens, 5-hour limit, cost in euros). A ••• menu offers
version, colour (8 choices), title (auto or typed with `/title`), a list of files and pages made in the session
and of the code blocks in Claude's replies (commands, config) with a Copy button, compact and stop.

Unofficial community mod; not made or endorsed by Anthropic.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install pinned-header --marketplace cavadji/pinned-header
```

Answer `y` to add the marketplace, then pick a scope (user is the default).

From a shell:

```
claude plugin install pinned-header --marketplace cavadji/pinned-header
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins,
Add marketplace with `cavadji/pinned-header`, then Add plugin.

## What it does

- Draws the header under the prompt; `/info` shows the version, user and folder.
- Shortens your home folder to `~` in the path it shows.
- Network and model use, so you know before installing:
  - it asks a small model (Haiku, on your own Claude account) to name the session's job from your recent
    prompts, and to spot when a reply asks you to do something;
  - it fetches the European Central Bank's public daily exchange rate to show cost in euros.
- It stores nothing outside Claude Code's own plugin state.

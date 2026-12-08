# pinned-header

A Claude Code mod that keeps a small animated mascot, the Claude Code version, a ready/working spark and the
working folder always on screen, in the status line under the prompt. Your own status line command, if you have
one, still shows under it.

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

- Shows the header when the status line has room for 3 rows or more.
- Shortens your home folder to `~` in the path it shows.
- Reads nothing outside the session (version and working folder only), sends nothing anywhere.

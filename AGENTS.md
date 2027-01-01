# AGENTS.md

Rules for an AI coding agent that works on Playlists to Plex, and for the person who runs it. Code written by hand
follows the same rules. Where a change goes and how it is reviewed is in [CONTRIBUTING.md](CONTRIBUTING.md).

Playlists to Plex is a TypeScript monorepo on pnpm: a web app, a sync worker and shared packages, shipped as a Docker
image. It holds other people's Spotify and Plex credentials and writes to their Plex libraries.

## The pull request goes to `main`

- `main` is the only branch. Start your branch from it, and open the pull request against it.
- This repository is a fork itself, and GitHub's base menu also lists the project it came from. The base repository
  must be `chodeus/playlists-to-plex`.

## Before you write

- Read the code you are going to change, and the code that calls it.
- Do not write a function, an endpoint, a setting or a file path from memory: find it in the code. For a library or an
  outside API, read its documentation for the version that `pnpm-lock.yaml` pins.
- Read the rules for the files you change in [.coderabbit.yaml](.coderabbit.yaml), under `path_instructions`. The
  review of your pull request applies them.
- Make one change. Leave the code that the change does not need as it is: no reformatting, no renaming, no tidying.
- Keep a pull request under about 400 changed lines. Split a larger change into pull requests that each work alone.

## Comments

Add a comment only where a reader would otherwise make a mistake.

- A comment is one or two lines. A docstring is one line.
- It warns about a trap, or it points to related code. It does not say what the next line does, why you chose this
  way, or what the code was before.
- No banners, no section dividers, no `TODO`.
- A longer reason goes in the pull request text, not in the code.

```ts
// Bad: it says what the code says
// Loop over the tracks and match each one

// Good: it warns about a trap
// A job can run twice: this write must give the same result the second time
```

A comment, help text, label or test name that does not match the code is a bug. Check each one that you add or change.

## Code

`.coderabbit.yaml` has the rules for each path. The ones that most changes meet:

- A credential (a Spotify client secret, a Plex token, an MQTT password) never goes into a log line, an error body, or
  a URL that is logged. It never reaches the code that the browser loads.
- A sync job is safe to run again.
- A change to a match threshold or a scoring weight says why, in the pull request.
- Do not edit `CHANGELOG.md`, `.release-please-manifest.json` or the `version` in `package.json`. A release writes
  them.
- Write the code yourself. Do not copy code from another project.

## Tests

- A change to what the app does comes with a test. A bug fix comes with a test that fails without the fix.
- A test runs the app's real code and checks what a user would see: a playlist in Plex, a page's text, a log line. It
  does not copy the code under test, and it does not put a stand-in in its place.
- Prove each new test: take your change out, see the test fail, put the change back.
- A stand-in is for the outside world only (Spotify, Plex, the network), never for the code under test.

## Before you open the pull request

1. Run the checks, in this order. They need Node 22.13 or newer and pnpm; `package.json` names the pnpm version under
   `packageManager`:

   ```bash
   pnpm install --frozen-lockfile
   pnpm run build:packages
   pnpm --filter @spotify-to-plex/sync-worker run build
   pnpm run type-check
   pnpm run lint
   pnpm run test:packages
   pnpm run test:node
   ```

2. Get a second review of the finished diff. Start a new session, or a second agent, that has not seen your work. Give
   it the diff, this file and `.coderabbit.yaml`. Do not give it your notes or your reasoning. Ask it for real
   failures only: an input or a state, and the wrong result that a user would see.

3. Reproduce each failure it reports, then fix it. If you leave one, say why in the pull request.

4. Read your whole diff once more. Take out debug output, every change that the pull request does not need, and every
   comment over two lines.

5. Fill in the pull request template, and check that the base repository is `chodeus/playlists-to-plex`.

## The pull request

- The title follows Conventional Commits: `fix: …` or `feat: …`, with a scope where it helps, as in `fix(sync): …`.
  After the prefix it says in plain words what a user gets. A pull request of one commit gives that commit the same
  subject. The release notes are written from it.
- The text says what changes and how you tested it, in a few lines.
- The commits and the text describe the change and nothing else: no tool signature, no `Co-authored-by` line for a
  tool, no link to a chat session.

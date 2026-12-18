# Tabicorn: working notes for Claude

Tabicorn is a browser collecting game shipped as a Manifest V3 Chrome extension. Characters from the startup world (founders, investors, operators) spawn on the pages you browse; you "pitch" them on a timing bar to sign them into your Rolodex. Seven rarity tiers: D (grey), C (green), B (blue), A (purple), S (gold), SS (red), SSS (rainbow).

## Layout
- `src/`: the game engine. Service worker (`sw.js`, the only writer of state), always-on loader (`loader.js`), the spawn/encounter overlay (`game.js`), buddy (`buddy.js`) and popup (`popup.*`). Shared tables live in `data.js`.
- `content/<pack>/`: content packs. A pack supplies every name, line of text, item, tier ladder, route and image; the engine has none of its own.
- `scripts/`: build helpers, the IP guard (`ip-guard.mjs`) and repo guard (`repo-guard.mjs`).
- `test/`: Playwright end-to-end tests plus local fixture pages.

## Content packs
- `content/example/` is the only pack in the repo. Its `pack.js` is public and its art is generated locally by `npm run example`. Use it to run and test the engine.
- Tabicorn's own pack (`content/startup/`) is private and gitignored: art, character names and copy are not part of this repo. Don't add it, recreate it, or describe its contents here.
- Pack format: see `content/example/pack.js`. Anything a pack doesn't define falls back to engine defaults.
- Never commit images outside `docs/media/`, or any file under `content/` other than `content/example/pack.js`. The pre-commit hook enforces this.

## Commands
- `npm run example`: generate the example pack's art (first run only)
- `npm run build:example`: build with the example pack, output in `dist-example/`
- `npm run build:startup`: build Tabicorn (needs the private pack)
- `npm run release`: store build of Tabicorn; runs the IP guard and writes `store/tabicorn-<version>.zip`
- `npm run fixtures`: start the local test server (needed by the tests)
- `npm test`, `npm run test:stage2`, `test:stage3`, `test:stage4`, `test:status`: end-to-end suites
- `npm run repo-guard`: check everything git would commit

## How to work in this repo
- **Stay on the task you were given.** Make the requested change, build it, show it. Don't go looking for hypothetical edge cases, refactors or "things that might break" unless asked.
- The engine (`src/`), catch math, economy, spawning and tests already work. Treat them as stable and don't touch them for a content change.
- Verify with one quick check (build and look at the result), not a full audit. Run the full test suite only when engine code changed.
- If something is genuinely blocking, say it in one line and keep going on everything else.
- Short updates. No long risk write-ups.
- Keep all copy original. `scripts/ip-guard.mjs` blocks third-party franchise terms; if it flags something, reword it rather than loosening the guard.

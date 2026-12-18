# Tabicorn — working notes for Claude

Tabicorn is a Pokemon Go-style Chrome extension: startup/tech-ecosystem characters spawn on pages you browse and you "pitch" (catch) them into your Rolodex. The public pack is `content/startup/`. The Pokemon pack (`content/pokemon/`) is personal-only and stays out of anything public.

## How to work in this repo
- **Stay on the task you were given.** Do the requested change, build it, show it. Don't go hunting for hypothetical edge cases, refactors, or "things that might break" unless asked.
- The game engine (`src/`), catch math, economy, spawning and tests already work. Treat them as stable. Don't touch them for a content change.
- Verify with one quick check (build + look at the result), not a full audit. Run the full test suite only when engine code changed.
- If something is genuinely blocking, say it in one line and keep going on everything else.
- Short updates. No long risk write-ups.

## Current focus: the roster
- Roster lives in `content/startup/pack.js` (`NAMES`, `TIER_IDS`) and the art specs in `content/startup/tools/people.py` (tier dicts `D`, `C`, `B`, `A`, `S_`, `SS`, `SSS`).
- Sprite IDs are 1-based positions in `NAMES`; `TIER_IDS` maps tiers to IDs. Keep the two in sync and keep tier counts the same unless told otherwise.
- Art is generated: `python3 content/startup/tools/people.py content/startup/assets/sprites/main [name-filter]`, then `npm run build:startup`.
- D and C tiers are generic "everyone you meet in tech" archetypes and are fine as they are.
- B tier (partly) and A through SSS should read as the **recognizable icons of the tech ecosystem**: the figures people instantly clock from X, YC, Sand Hill Road, etc. Higher tier = more legendary.

## Tiers
D grey · C green · B blue · A purple · S gold · SS red · SSS rainbow. Rarity weights and catch numbers are in `pack.js` `tiers`; don't change them for roster work.

## Commands
- `npm run build:startup` — build the Tabicorn extension
- `npm test` — e2e (only after engine changes)

## Roster as of Dec 2026 (B swaps + A-SSS)
Rule: parody icons only. Signature look + pun name; no real names in code, comments, or copy.
- B (swapped): The Batch Founder, The Thread Guy, The $100M Researcher, The Nomad Hacker, The Vibe Coder
- A: The Fleece Vest, The Essayist, The Contrarian, The Techno-Optimist, The Pod Investor, The Cloud CEO, The Protocol Kid, The Solo GP
- S: The Garage Wizard, The Metamorph, The AGI Whisperer, The Moonshot Founder, The Software Mogul, The Godfather of AI
- SS: The Leather Jacket, The Technoking, The Everything Store
- SSS: The Turtleneck
- Preview sheet: `docs/media/roster-preview.png`
- Extras (appended as ids 73+ so old saves keep their ids; add new characters to `EXTRA` in people.py and the end of `NAMES`): 73 The Waterloo Intern (B), 74 The Berkeley Intern (B), 75 The Rideshare Driver (C), 76 BCI Researcher (A)

## Route mode (v1)
- Routes are defined in `PACK.routes` in `content/startup/pack.js`: `{ id, name, blurb, ids }`. The `ids` list is the route's spawn pool and should cover every tier.
- Live routes: SoMa and Sand Hill Road. More SF routes come later (Hayes Valley, South Park, Palo Alto, Cupertino).
- Engine: `ROUTE_MS` (20 min run) and `ROUTE_GAP_MS` (30-90s spawns) in `src/data.js`. In `src/sw.js`, `setRoute` (msg `route`), `routeOn`, and `pickPid` roll the tier with normal odds, then pick from the route pool.
- Free to start, one route at a time. No bosses or trainer battles yet.
- Regular mode is unchanged: normal pace, and anything can spawn at the global tier rates.
- Popup: the "Routes" card on the Trainer tab. It's hidden for packs with no routes.

# Contributing

## IP rules (non-negotiable)

This project contains **no third-party franchise content**, and it must stay that way.

1. **No art in the repo, ever.** Content packs stay local (gitignored), and the guard refuses image files in commits.
2. **Your own art must be original** (or properly licensed): no traced, edited or "inspired-by" redraws of existing creatures, logos or items, and no look-alikes of famous designs.
3. **No franchise names, slogans or game lines** anywhere in the repo: code, comments, tests or docs.
4. **The IP guard enforces this:**
   - `npm install` enables a pre-commit hook that runs `node scripts/repo-guard.mjs` on everything git would commit.
   - CI runs the same check, plus a store-target build that scans the built extension and refuses to package if anything is found.
5. If the guard flags something, remove it. Don't bypass the hook.

## Content packs

The engine (`src/`) has no content. A pack in `content/<id>/` supplies:
- `pack.js` exporting `PACK` (game name, words like "creature"/"collection", item names and sprites, every game line), `NAMES` (index 1..N) and `TIER_IDS` (which ids are common/uncommon/rare/legendary/mythical)
- `assets/sprites/<set>/<id>.png`, `assets/items/*.png` and `assets/icons/icon{16,32,48,128}.png`

Optional extras (see DESIGN.md): `routes` (a route may set `opensAfter`), `routeRegions`, `routeOdds`, `routesOpen`, `routeStampReward`, `habitats`, `habitatChance`, `secrets`, `pageTraits`, `traitOnly`, `starters`, `onboarding`, `reputation`, `pitchRules`, `legendGate`, `hardBar`. Leave any out and that feature just stays off.

See `content/example/pack.js` for the shape (the only pack in this repo).

**Packs are private by default.** Everything in `content/` is gitignored except `content/example/pack.js`, and the repo guard refuses image files or pack contents in any commit. To work on your own pack:
1. Copy `content/example/` to `content/<your-pack>/` and add your art under `assets/`.
2. Put the pack id in a `.pack` file (also gitignored). `npm run build` will then use it, and the IP guard will learn its names and images.
3. Mark any pack containing third-party material with `personalOnly: true`; the store build refuses those.

## Dev

```
npm install
npm run example          # throwaway example art (if you have no pack of your own)
npm run build            # dev build of your .pack / Tabicorn / example pack -> dist/ (+ dist-test/ for tests)
npm run release          # store build of Tabicorn (private pack) + IP guard + upload zip
npm run verify-zip       # check the exact upload zip (static + browser; starts its own test server)
npm run fixtures         # local test pages (keep running), then:
npm test && npm run test:stage2 && npm run test:status && npm run test:stage3 && npm run test:stage4
# or all of it in one go (builds, starts the fixtures server, runs every suite):
npm run test:all
```

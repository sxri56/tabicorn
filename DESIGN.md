# Design

## Spawning
- One global `nextSpawnAt` in `chrome.storage.local`. Each content script on a visible tab sets one `setTimeout` to it. When it fires, the tab must be visible and focused, not typing, not fullscreen, with no `:modal` open and zoom ≤1.5×. Then it asks the SW to **claim**. The SW grants only if the time has come and no encounter is live, then moves the clock forward.
- First spawn is 20–60s after access is granted. After that the gap depends on pace: Chill 6–18 min, Normal 3–12, Lots 1.5–6; a lure makes it 1–3 min. A spawn despawns after 45s; engaging extends it to 10 min. A browser restart never pulls a spawn closer.

- Tab spam can't farm spawns: claims are serialized in the SW, only one encounter can be live, and the clock moves forward the moment a claim is granted. Running, ignoring or closing the tab never resets it.

## Routes
- A pack lists routes in `PACK.routes` (`id`, `region`, `name`, `blurb`, `ids`). Starting one is free and lasts 20 min; spawns come every 30–90s.
- On a route, D–A tiers roll with `PACK.routeOdds` (only tiers the route actually has) and come only from that route's group. S and up keep their global weight and pool. Habitats, secrets and page traits are off while a route runs.
- **Stamps:** signing every member of a route's group (in any mode) stamps it once and pays `PACK.routeStampReward` (default 500 coins + 3 tier-3 pitches).
- **Unlocks:** the first `PACK.routesOpen` routes (pack order) start open and each stamp opens the next. The SW refuses a locked route. Packs without `routesOpen` keep every route open.

## Habitats, secrets, page traits
- Off-route only. **Habitats:** sites with locals; if the rolled tier has one, they show up 60% of the time (`habitatChance`).
- **Secrets:** a character tied to a host, path and/or hour of day, found once per save. The first undiscovered match for the page wins.
- **Page traits:** dark pages, 404s and paywalls are detected at claim time and can bring their own small pools.

## Catch math
`P = 1 − (1 − base)^(ball × throw × treat)`
- base by tier: Common .40 · Uncommon .25 · Rare .12 · Legendary .05 · Mythical .03
- balls: ×1 · ×1.5 · ×2 · guaranteed
- throw zone by |x − 0.5|: Excellent ≤.04 (×1.85) · Great ≤.12 (×1.5) · Nice ≤.24 (×1.15) · Okay ≤.40 (×1) · else miss
- treats ×1.5 / ×2.5, eaten only when the ball connects
- breakout shakes come from the roll margin (closer roll = more shakes); flee per breakout 10/15/20/25/30% by tier
- bar speed rises with rarity and slows ×0.7 after two misses
- the first encounters are a tutorial: coaching, and the first catch can't fail

## Economy
- Coins per catch: C 8 · U 20 · R 60 · L 250 · M 750. Throw bonus +2/+5/+10; new entry +25; sparkly variant (1/256) +50; streak +10/day (cap 100).
- XP per catch: 100/200/500/2500/5000; level cost `500 × lv^1.2`, cap 40.
- Shop: ball tiers 1–4, two treats, lure, boost, all level-gated; tier-4 ball limited to 1 per week.
- Daily: 10 basic balls (≥20h apart); empty-bag rescue +3; duplicate transfer +3 coins; 3 daily tasks.
- Milestones scale to the pack's creature count.
- Simulated over 90 days (light / median / heavy / trackpad players): nobody runs dry, coins stay roughly 100–550, and the store stays relevant.

## State
- The SW is the single writer. Save schema is versioned with migrations, and the in-memory cache is dropped if storage changes underneath it.
- Neutral item ids: b1–b4, t1, t2, lure, boost. Display names come from the pack.
- Buffs only count while `at ≤ now < until`, so clock changes can't stretch them.

## Rendering & performance
- Closed shadow root, `adoptedStyleSheets`, `createElement` only (Trusted Types safe). Sprites are drawn to `<canvas>` from base64 sent by the SW, so they're immune to page `img-src` CSP.
- Only finite Web Animations are used, and they're cancelled before their nodes are removed. AudioContext is created on first use and closed afterwards; the spawn chime is deferred to idle time.

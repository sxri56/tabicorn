# Tabicorn

**Founders, VCs and startup legends spawn on the pages you browse.** Click one, time your pitch on the moving bar, and send a Cold Email, a Warm Intro or a Term Sheet. Sign them, fill your Rolodex, and chase the one-in-2,000 Turtleneck.

![Tabicorn demo: the WaterlooWorks Refresher spawns on the University of Waterloo homepage and gets signed](docs/media/demo.gif)

*Spotted on uwaterloo.ca. Characters spawn on any normal website, and some sites have locals of their own.*

235 characters across seven tiers, from **D** (the Intern, the Reply Guy, the Stealth Founder) to **S**, **SS** and the rainbow **SSS**. Get "left on read", hear "love it, but it's early for us", ring the bell when you close.

| | | |
|---|---|---|
| ![Rolodex](docs/media/popup-dex.png) | ![Scout profile](docs/media/popup-trainer.png) | ![Store](docs/media/popup-store.png) |

Runs entirely in your browser: no servers, no accounts, no tracking. Your progress lives in `chrome.storage` and can be backed up to a file.

## Play it

**Chrome Web Store:** [Add Tabicorn to Chrome](STORE_LINK_TBD) *(link coming once the listing is live)*

Or install from GitHub:

1. Download the latest `tabicorn-x.y.z.zip` from [**Releases**](../../releases) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the unzipped folder.
4. On the welcome page, click **Turn on spawns**. Your first builder shows up within a minute. They only appear on normal web pages, not on the New Tab page.

Works in Chrome, Edge, Brave and Arc. Free and open source.

## Build from source

This repo is **code only**: Tabicorn's art and characters live in a private content pack. A throwaway `example` pack lets you run the engine:

```
npm install
npm run example          # generate throwaway example art (not committed)
npm run build:example    # -> dist-example/
```
Then load `dist-example/` unpacked the same way.

## What's in it

- **Spawns:** one global spawn timer shared by all tabs (pull/claim, so there's never more than one). It only spawns on a visible, focused tab, never while you're typing, in fullscreen or behind a modal. Pace options: Chill, Normal or Lots. There's also snooze and a per-site block.
- **Catch screen:** a timing bar (okay/nice/great/excellent), a throw arc, a capture flash, 1–3 shakes, breakouts and flees. Synthesized chiptune SFX with mute.
- **Economy:** seven rarity tiers (D → C → B → A → S → SS → SSS), four pitch tiers, treats, a spawn lure, a 2× boost, a level-gated shop, duplicate transfers, collection milestones, daily tasks and daily streaks. Clock tricks are guarded against. The design was tuned with a 90-day simulation of light, median and heavy players.
- **Route mode:** start a 20-minute route for spawns every 30–90 seconds, drawn from that area's own crowd. Two routes start open (SoMa and Sand Hill Road). Sign a route's whole group to stamp it, and each stamp unlocks the next route, from SF Bay neighborhoods to campuses like Waterloo, Berkeley and Stanford. Twelve more Bay Area routes (Dogpatch, the Presidio, the Marina, Embarcadero, North Beach, Golden Gate Park, Mission Bay, the Haight, Ocean Beach, Twin Peaks, Palo Alto and Menlo Park) each open when a neighboring route is stamped.
- **Rolodex:** grouped by rarity, D up to SSS, with a signed count per tier.
- **First signing:** on install, the AI Research Scientist walks you through the game and you pick a starter: the Waterloo, Berkeley or MIT intern. Your school's campus route opens from day one.
- **Reputation:** Excellent pitches build it, misses and walk-outs cost it. High rep makes characters less likely to walk, and VCs start reading your Cold Emails.
- **Picky legends:** S-tier wants a Warm Intro or better, SS and SSS only take Term Sheets, and they only show up once you've stamped a route. Their sweet spot shrinks and drifts every time you whiff, and the SSS throws a fake-out.
- **Habitats and secrets:** some sites have locals who show up more often there, plus a few hidden characters tied to particular pages and times of day.
- **Buddy:** a draggable corner companion that reacts to spawns and catches and earns coins for active browsing (daily cap, no idle farming).
- **Backup:** export/import with full validation of the imported file.

## Performance

| | Result |
|---|---|
| Always-on content script | 1.6 KB min |
| Idle script time per page | 0 ms/min (same as no extension); 1.25 ms/min with the buddy shown |
| Game code | ~27 KB, injected only into the tab where something spawns |
| Long tasks at spawn / catch screen | none |

Permissions: `storage`, `scripting` and `activeTab` (lets the popup see which site you're on, only when you open it), plus **optional** site access: a few sites, any single site you add from the popup, or everywhere. Nothing is asked for until after a practice catch on the welcome page. No `tabs`, no `web_accessible_resources` (sprites are sent from the service worker, so pages can't fingerprint the extension). There are no network requests at all.

## Architecture

- `src/sw.js`: the service worker is the single writer of state (serialized commit queue). It handles spawn claims, catch RNG, rewards, tasks and backups.
- `src/loader.js`: the always-on content script (timers and guards only, no DOM).
- `src/game.js`: injected on spawn. It uses a closed shadow root and top-layer popovers, so page CSS, z-index and transforms can't break it.
- `src/buddy.js`: only registered while a buddy is shown.
- `src/popup.*`: tabs for Scout, Rolodex, Store, Bag and Settings.
- `content/<pack>/`: all names, text, items and art (see CONTRIBUTING.md). Only `content/example/pack.js` is in the repo.

## IP policy

This repo ships **no third-party franchise content**, and the game's art stays out of it (only the README screenshots in `docs/media/`). Characters are original pixel-art archetypes and parodies of startup-world types; none uses a real person's name. A pre-commit hook and CI:
- refuse any image file (outside `docs/media/`) or private content pack in a commit
- scan every committed file and every store build for franchise names, items, slogans and game lines

See CONTRIBUTING.md.

## Disclaimer

Tabicorn is parody and satire. Every character is a fictional, original pixel-art caricature of a startup-world type. Some lampoon famous tech personas, but none is meant to depict, replicate or speak for any real person or their life, and nothing here is endorsed by or affiliated with any person, company, school or website it references.

## License

Code: MIT (`LICENSE`). The game's art, characters, names and text are not in this repo and are all rights reserved (`ASSETS-LICENSE.md`).

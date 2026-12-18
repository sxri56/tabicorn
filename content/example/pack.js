// EXAMPLE content pack: the only pack in the public repo. Throwaway names and text so the engine
// runs from a fresh clone. Its art is generated locally by `npm run example` and is gitignored.
// Copy this folder to make your own pack (keep it out of git if it holds art you want to protect).
export const PACK = {
  id: "example",
  personalOnly: false,
  gameName: "Spawn Engine Demo",
  description: "Example build of an open-source browser collecting game engine.",
  creature: "creature",
  creatures: "creatures",
  dex: "Collection",
  player: "Player",
  spriteSets: { main: "Default" },
  defaultSet: "main",
  treatWord: "treats",
  footer: "Example content pack.",
  items: {
    b1:    { name: "Basic Ball",  sprite: "ball-1",  desc: "×1 catch rate." },
    b2:    { name: "Good Ball",   sprite: "ball-2",  desc: "×1.5 catch rate." },
    b3:    { name: "Better Ball", sprite: "ball-3",  desc: "×2 catch rate." },
    b4:    { name: "Sure Ball",   sprite: "ball-4",  desc: "Always catches." },
    t1:    { name: "Treat",       sprite: "treat-1", desc: "Next throw ×1.5 catch rate." },
    t2:    { name: "Big Treat",   sprite: "treat-2", desc: "Next throw ×2.5 catch rate." },
    lure:  { name: "Lure",        sprite: "lure",    desc: "30 min: creatures every 1–3 min." },
    boost: { name: "Boost",       sprite: "boost",   desc: "30 min: double coins and XP." },
  },
  milestoneTitles: ["Milestone 1", "Milestone 2", "Milestone 3", "Milestone 4", "Complete"],
  text: {
    appeared: (n) => `A ${n} showed up!`,
    spawnAria: (n) => `A ${n} showed up on this page. Click to try catching it.`,
    encounterTitle: (n) => `${n}`,
    catchAria: (n) => `Catch ${n}`,
    aim: "Line up your throw...",
    go: (item) => `${item}!`,
    gift: (n, item) => `Daily bonus: +${n} ${item}s!`,
    rescue: (n) => `Out of balls? Have ${n}.`,
    miss: "Missed!",
    missSlow: "Missed again. The bar slows down.",
    caught: (n) => `Caught ${n}!`,
    newEntry: "NEW! Added to your Collection.",
    newEntryLine: "New Collection entry",
    breakout: { 1: "It got out!", 2: "Close! It got out.", 3: "So close! It got out." },
    fled: (n) => `${n} ran off.`,
    outOfBalls: "You're out of balls.",
    ran: "You left.",
    vanished: "It wandered off...",
    treat: (name, mult) => `${name}! Next throw ×${mult}.`,
    treatAway: "Treat put away.",
    shiny: "★ RARE COLOR",
    hint: "CLICK / SPACE throw · 1-4 ball · 5/6 treat · ESC leave",
  },
};

export const NAMES = ["", ...Array.from({ length: 12 }, (_, i) => `Example ${String(i + 1).padStart(2, "0")}`)];

export const TIER_IDS = {
  common: [1, 2, 3, 4, 5, 6],
  uncommon: [7, 8, 9],
  rare: [10],
  legendary: [11],
  mythical: [12],
};

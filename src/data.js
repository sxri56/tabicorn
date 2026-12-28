// Engine data + tuning. Contains NO franchise content: every name, line of text, sprite and
// creature count comes from the content pack (`pack` is aliased at build time to content/<pack>/pack.js).
import { PACK, NAMES, TIER_IDS } from "pack";
export { PACK, NAMES };

export const TOTAL = NAMES.length - 1; // NAMES[0] is unused so ids start at 1

// spawn weight, base catch, flee per breakout, coins, xp, bar sweeps/sec.
// A pack may bring its own ladder (PACK.tiers: ordered low→high); otherwise the default 5 tiers.
// `color` may be any CSS background (a gradient works, e.g. for a rainbow tier).
const DEFAULT_TIERS = [
  { key: "common",    weight: 0.700, base: 0.40, flee: 0.10, coins: 8,   xp: 100,  speed: 1.00, label: "Common",    color: "#7a8a70" },
  { key: "uncommon",  weight: 0.220, base: 0.25, flee: 0.15, coins: 20,  xp: 200,  speed: 1.15, label: "Uncommon",  color: "#3f8fd0" },
  { key: "rare",      weight: 0.065, base: 0.12, flee: 0.20, coins: 60,  xp: 500,  speed: 1.30, label: "Rare",      color: "#a050d0" },
  { key: "legendary", weight: 0.014, base: 0.05, flee: 0.25, coins: 250, xp: 2500, speed: 1.50, label: "Legendary", color: "#e0a020" },
  { key: "mythical",  weight: 0.001, base: 0.03, flee: 0.30, coins: 750, xp: 5000, speed: 1.60, label: "Mythical",  color: "#ff5fa0" },
];
const LADDER = PACK.tiers || DEFAULT_TIERS;
export const TIER_ORDER = /* @__PURE__ */ LADDER.map((t) => t.key);
export const TIERS = /* @__PURE__ */ Object.fromEntries(LADDER.map((t) => [t.key, { ...t, ids: TIER_IDS[t.key] || [] }]));
export const TIER_LOW = TIER_ORDER[0];                       // first-ever spawn, roll fallback
export const TIER_TOP = TIER_ORDER[TIER_ORDER.length - 1];   // can't flee on its first breakout
// tiers that count as "rare or better" for daily tasks; top two are "legend" tiers (held back in dev fills)
export const RARE_PLUS = /* @__PURE__ */ TIER_ORDER.slice(PACK.rarePlusFrom ?? 2);
export const LEGEND_TIERS = /* @__PURE__ */ TIER_ORDER.slice(-(PACK.legendTiers ?? 2));
export const TIER_OF = /* @__PURE__ */ (() => { const o = {}; for (const t of TIER_ORDER) for (const id of TIERS[t].ids) o[id] = t; return o; })();

// Neutral internal item ids. Display names/sprites come from PACK.items.
// b1..b4 = catch devices (b4 never fails), t1/t2 = treats, lure = more spawns, boost = 2x coins/xp
const mech = {
  b1:    { kind: "ball",  mult: 1.0 },
  b2:    { kind: "ball",  mult: 1.5 },
  b3:    { kind: "ball",  mult: 2.0 },
  b4:    { kind: "ball",  mult: Infinity },
  t1:    { kind: "treat", mult: 1.5 },
  t2:    { kind: "treat", mult: 2.5 },
  lure:  { kind: "buff" },
  boost: { kind: "buff" },
};
export const ITEMS = /* @__PURE__ */ Object.fromEntries(Object.entries(mech).map(([k, m]) => [k, { ...m, ...PACK.items[k] }]));
export const ITEM_ORDER = ["b1", "b2", "b3", "b4", "t1", "t2", "lure", "boost"];
export const BALLS = /* @__PURE__ */ Object.fromEntries(["b1", "b2", "b3", "b4"].map((k) => [k, ITEMS[k]]));
export const BALL_ORDER = ["b1", "b2", "b3", "b4"];
export const BERRIES = /* @__PURE__ */ Object.fromEntries(["t1", "t2"].map((k) => [k, ITEMS[k]]));
export const BERRY_ORDER = ["t1", "t2"];

// distance-from-centre thresholds (|x-0.5|) on the timing bar
export const THROWS = [
  { q: "excellent", max: 0.04, mult: 1.85, coins: 10, xp: 100 },
  { q: "great",     max: 0.12, mult: 1.50, coins: 5,  xp: 0 },
  { q: "nice",      max: 0.24, mult: 1.15, coins: 2,  xp: 0 },
  { q: "okay",      max: 0.40, mult: 1.00, coins: 0,  xp: 0 },
];
export const THROW_BY_Q = /* @__PURE__ */ Object.fromEntries(THROWS.map((t) => [t.q, t]));

export const ECON = {
  startCoins: 100,
  startBalls: 20,
  dailyGiftBalls: 10,
  dailyGiftMinGapMs: 20 * 3600e3,
  rescueBalls: 3,
  newDexCoins: 25,
  newDexXp: 500,
  shinyCoins: 50,
  shinyChance: 1 / 256,
  streakCoinsPerDay: 10,
  streakCoinsCap: 100,
  firstSpawnMs: [20e3, 60e3],
  gapMs: [3 * 60e3, 12 * 60e3],
  restartMinMs: 20e3,
  despawnMs: 45e3,
  engagedTtlMs: 10 * 60e3,
  maxLevel: 40,
};
export const xpForLevel = (lv) => Math.floor(500 * Math.pow(lv, 1.2));
export const SPRITE_SETS = PACK.spriteSets;

// qty = units per purchase. weekly = max purchases per 7 days.
export const STORE = [
  { id: "b1x10", item: "b1",    qty: 10, price: 50,   level: 1 },
  { id: "b1",    item: "b1",    qty: 1,  price: 5,    level: 1 },
  { id: "t1",    item: "t1",    qty: 1,  price: 12,   level: 1 },
  { id: "lure",  item: "lure",  qty: 1,  price: 180,  level: 3 },
  { id: "b2",    item: "b2",    qty: 1,  price: 18,   level: 5 },
  { id: "b2x10", item: "b2",    qty: 10, price: 180,  level: 5 },
  { id: "boost", item: "boost", qty: 1,  price: 220,  level: 8 },
  { id: "b3",    item: "b3",    qty: 1,  price: 40,   level: 12 },
  { id: "b3x10", item: "b3",    qty: 10, price: 400,  level: 12 },
  { id: "t2",    item: "t2",    qty: 1,  price: 60,   level: 15 },
  { id: "b4",    item: "b4",    qty: 1,  price: 2500, level: 25, weekly: 1 },
];

export const BUFF_MS = 30 * 60e3;
export const LURE_GAP_MS = [60e3, 3 * 60e3];
export const ROUTE_MS = 20 * 60e3;              // one route run
export const ROUTE_GAP_MS = [30e3, 90e3];        // spawns every 30-90s while on a route
export const ROUTES = PACK.routes || [];
// Progressive unlocks: the first `routesOpen` routes (pack order) start open; each stamped route opens the next one.
// Routes with `opensAfter` sit outside the chain: each opens once the route it names is stamped (v1.4).
export const CHAIN_ROUTES = ROUTES.filter((r) => !r.opensAfter);
export const routesUnlocked = (stamps) => Math.min(CHAIN_ROUTES.length, (PACK.routesOpen ?? CHAIN_ROUTES.length) + ROUTES.filter((r) => stamps?.[r.id]).length);
// `starterRoute`: the campus route your starter opened (always open for you).
export const routeUnlocked = (stamps, id, starterRoute) => {
  const r = ROUTES.find((x) => x.id === id); if (!r) return false;
  if (id === starterRoute) return true;
  if (r.opensAfter) return !!stamps?.[r.opensAfter];
  return CHAIN_ROUTES.indexOf(r) < routesUnlocked(stamps);
};

// ---------- v1.2: starters, reputation, pitch rules, legend gate, hard bar (all optional per pack) ----------
export const STARTERS = PACK.starters || [];
export const ONBOARDING = PACK.onboarding || null;
export const REP = PACK.reputation || null;
export const repOf = (s) => (REP ? Math.min(100, Math.max(0, s.rep ?? REP.start ?? 50)) : 50);
// Flee-chance multiplier from reputation: linear from fleeAt0 (rep 0) to fleeAt100 (rep 100).
export const repFleeMult = (rep) => (REP ? REP.fleeAt0 + ((REP.fleeAt100 - REP.fleeAt0) * rep) / 100 : 1);
// Can this pitch reach this character? { ok, mult } or { ok: false, need, why: "tier" | "cold" }.
// Blocked pitches aren't spent: the character just says what they want.
export function pitchCheck(pid, tier, rep, ball) {
  const P = PACK.pitchRules; if (!P || ball === "b4") return { ok: true, mult: 1 };
  const need = P.minBall?.[tier];
  if (need && BALL_ORDER.indexOf(ball) < BALL_ORDER.indexOf(need)) return { ok: false, need, why: "tier" };
  if (ball === "b1" && (P.investors || []).includes(+pid)) {
    if (rep < (P.coldHalfAt ?? 0)) return { ok: false, need: "b2", why: "cold" };
    if (rep < (P.coldFullAt ?? 0)) return { ok: true, mult: 0.5, half: true };
  }
  return { ok: true, mult: 1 };
}
export const LEGEND_GATE = PACK.legendGate || null;
export const HARD_BAR = PACK.hardBar || null;

// ---------- v1.3: per-site access ----------
// Hosts offered as a one-click "just a few sites" grant (pack-defined; none = only "everywhere" + per-site later).
export const SITE_PACK = PACK.sitePack || [];
// Match patterns for one site, subdomains included (IPs / single-label hosts get an exact pattern only).
export const sitePatterns = (host) => (/^[\d.]+$/.test(host) || !host.includes(".") ? [`*://${host}/*`] : [`*://${host}/*`, `*://*.${host}/*`]);
// Signing a route's whole D-A group earns a one-time stamp. Packs can override the reward.
// Habitats + secrets (see the pack). Hosts match exactly or as a parent domain (x.com matches m.x.com).
export const HABITATS = PACK.habitats || [];
export const HABITAT_CHANCE = PACK.habitatChance ?? 0.6;
export const SECRETS = PACK.secrets || [];
export const SECRET_REWARD = PACK.secretReward || { coins: 150 };
export const HABITAT_BONUS = 0.5;
export const PAGE_TRAITS = PACK.pageTraits || {};
export const TRAIT_ONLY = new Set(PACK.traitOnly || []);   // never picked at random or on routes
export const CHAR_FLEE = PACK.charFlee || {}; // +50% coins for a catch on home turf
export const ROUTE_STAMP_REWARD = PACK.routeStampReward || { coins: 500, b3: 3 };
export const TRANSFER_COINS = 3;

// Collection milestones: scaled to the pack's creature count. Titles come from the pack.
const MS = [
  { at: 10,    reward: { b2: 10, coins: 100 } },
  { at: 25,    reward: { b3: 5, boost: 1, coins: 200 } },
  { at: 50,    reward: { lure: 1, b3: 10, coins: 500 } },
  { at: 100,   reward: { b4: 1, coins: 1000 } },
  { at: TOTAL, reward: { b4: 3, coins: 5000 } },
];
export const MILESTONES = /* @__PURE__ */ MS.map((m, i) => ({ ...m, title: PACK.milestoneTitles[i] }))
  .filter((m, i, a) => m.at <= TOTAL && (i === a.length - 1 || m.at < TOTAL));

export const DEFAULT_BLOCKED = ["meet.google.com", "zoom.us", "docs.google.com"];
export { BUDDY } from "./buddy-const.js";

// ---------- Stage 4: pace, daily tasks, tutorial ----------
export const PACES = {
  chill:  { label: "Chill (every 6–18 min)",   gapMs: [6 * 60e3, 18 * 60e3] },
  normal: { label: "Normal (every 3–12 min)",  gapMs: [3 * 60e3, 12 * 60e3] },
  lots:   { label: "Lots (every 1.5–6 min)",   gapMs: [90e3, 6 * 60e3] },
};
export const PACE_ORDER = ["chill", "normal", "lots"];

// Daily tasks: 3 a day, different types, picked deterministically from the date.
// `ev` = the game event that advances it. Labels are built from the pack's words.
export const TASK_POOL = [
  { type: "catch3",  ev: "catch",     target: 3, reward: { coins: 30 },          label: () => `Catch 3 ${PACK.creatures}` },
  { type: "catch6",  ev: "catch",     target: 6, reward: { coins: 50, b2: 2 },   label: () => `Catch 6 ${PACK.creatures}` },
  { type: "rare",    ev: "rare",      target: 1, reward: { coins: 60 },          label: () => { const l = TIERS[RARE_PLUS[0]].label; return `Catch ${/^[AEIOU]/i.test(l) && l.length > 1 || /^[AEFHILMNORSX]$/i.test(l) ? "an" : "a"} ${l}${l.length <= 3 ? "-tier" : ""} or better`; } },
  { type: "exc2",    ev: "excellent", target: 2, reward: { coins: 40 },          label: () => "Land 2 Excellent throws" },
  { type: "good5",   ev: "good",      target: 5, reward: { coins: 40, t1: 1 },   label: () => "Land 5 Great-or-better throws" },
  { type: "new1",    ev: "new",       target: 1, reward: { coins: 50 },          label: () => `Add a new ${PACK.creature} to your ${PACK.dex}` },
  { type: "treat2",  ev: "treat",     target: 2, reward: { coins: 30, t1: 1 },   label: () => `Use 2 ${PACK.treatWord || "treats"}` },
  { type: "first1",  ev: "firstball", target: 1, reward: { coins: 35 },          label: () => "Catch one with your very first throw" },
];
export const TUTORIAL_ENCOUNTERS = 2; // the first N encounters get coaching + an easy first catch

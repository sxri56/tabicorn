// Service worker: the ONLY writer of game state. Content-pack agnostic.
// Content scripts + popup send intents; this file validates, rolls RNG, commits.
import {
  NAMES, TIERS, TIER_ORDER, TIER_OF, TIER_LOW, TIER_TOP, RARE_PLUS, LEGEND_TIERS, BALLS, BALL_ORDER, THROW_BY_Q, ECON, xpForLevel,
  BERRIES, BERRY_ORDER, ITEMS, ITEM_ORDER, STORE, BUFF_MS, LURE_GAP_MS, ROUTE_MS, ROUTE_GAP_MS, ROUTES, routeUnlocked, ROUTE_STAMP_REWARD, HABITATS, HABITAT_CHANCE, SECRETS, SECRET_REWARD, HABITAT_BONUS, PAGE_TRAITS, TRAIT_ONLY, CHAR_FLEE, TRANSFER_COINS, MILESTONES, DEFAULT_BLOCKED, BUDDY, PACK, TOTAL, SPRITE_SETS, PACES, TASK_POOL, TUTORIAL_ENCOUNTERS,
  STARTERS, REP, repOf, repFleeMult, pitchCheck, LEGEND_GATE, HARD_BAR,
} from "./data.js";

const DEV = __DEV__;
const ORIGINS = ["http://*/*", "https://*/*"];
const SCRIPT_ID = "pkb-loader";
const BUDDY_ID = "pkb-buddy";

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const pathOf = (url) => { try { return new URL(url).pathname; } catch { return "/"; } };
const hostIn = (host, list) => list.some((d) => host === d || host.endsWith("." + d));
const inHours = (h, w) => !w || (w[0] <= w[1] ? h >= w[0] && h < w[1] : h >= w[0] || h < w[1]);
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
const isBlocked = (host, list) => !!host && list.some((h) => host === h || host.endsWith("." + h));

// ---------- state + serialized commit queue ----------
const SCHEMA = 5;
function freshState(now) {
  return migrate({
    v: 1,
    coins: ECON.startCoins, xp: 0, level: 1,
    inv: { b1: ECON.startBalls, b2: 0, b3: 0, b4: 0 },
    dex: {},            // id -> { c: count, s: shinyCount, f: firstCaughtMs }
    stats: { caught: 0, spawns: 0, engaged: 0, fled: 0, ran: 0, missed: 0, throws: 0, excellent: 0, shinies: 0, streak: 0, bestStreak: 0, lastCatchDay: null },
    settings: { muted: false, art: PACK.defaultSet },
    recent: [],
    nextSpawnAt: now + rand(...ECON.firstSpawnMs),
    lastSeenMs: now, lastGiftMs: now,
    debugTier: null,
  });
}
function migrate(s) {
  // Legacy-save migration only exists in personal builds (store builds never had old saves).
  if (__LEGACY__ && s.v < 4 && s.v >= 1 && !("b1" in s.inv)) {
    // v4: neutral item ids. Old saves used franchise-flavoured keys.
    const RENAME = PACK.legacyItemKeys || {}; // personal packs can map their old save keys to neutral ids
    const inv = {};
    for (const [k, v] of Object.entries(s.inv || {})) inv[RENAME[k] || k] = v;
    s.inv = inv;
    if (s.buffs) { const b = {}; for (const [k, v] of Object.entries(s.buffs)) b[RENAME[k] || k] = v; s.buffs = b; }
    if (s.milestones) s.milestones = s.milestones.filter((at) => at <= TOTAL);
  }
  if (s.v < 2) {
    for (const k of ITEM_ORDER) s.inv[k] ??= 0;
    s.buffs ??= {};                       // item -> { at, until }
    s.settings.blocked ??= [...DEFAULT_BLOCKED];
    s.snoozeUntil ??= 0;
    s.masterBuys ??= [];                  // purchase timestamps (weekly cap)
    s.milestones ??= [];                  // reached milestone `at` values
    Object.assign(s.stats, { berries: s.stats.berries ?? 0, transferred: s.stats.transferred ?? 0, coinsEarned: s.stats.coinsEarned ?? 0, coinsSpent: s.stats.coinsSpent ?? 0 });
  }
  if (s.v < 3) {
    s.buddy ??= { pid: null, shiny: false, hidden: false, pos: null, mins: 0, day: null, dayCoins: 0, lastTick: 0, earned: 0 };
  }
  if (s.v < 5) { s.settings.pace ??= "normal"; s.tasks ??= { day: null, list: [] }; }
  for (const k of ITEM_ORDER) s.inv[k] ??= 0;
  if (!s.route || !ROUTES.some((r) => r.id === s.route.id)) s.route = null;
  s.secrets ??= {};                                                  // secretId -> when it was found
  for (const id of Object.keys(s.secrets)) if (!SECRETS.some((x) => x.id === id)) delete s.secrets[id];
  s.stamps ??= {};                                                   // routeId -> when it was stamped
  for (const id of Object.keys(s.stamps)) if (!ROUTES.some((r) => r.id === id)) delete s.stamps[id];
  if (!SPRITE_SETS[s.settings.art]) s.settings.art = PACK.defaultSet;
  if (!PACES[s.settings.pace]) s.settings.pace = "normal";
  // drop dex entries / buddy that don't exist in this pack
  for (const id of Object.keys(s.dex)) if (+id < 1 || +id > TOTAL) delete s.dex[id];
  if (s.buddy?.pid > TOTAL) s.buddy.pid = null;
  if (REP) s.rep = repOf(s);                                       // v1.2: reputation 0-100
  if (!STARTERS.some((x) => x.pid === s.starter?.pid)) s.starter = null; // v1.2: { pid, route, at }
  s.introSeen = !!s.introSeen;
  s.sitesOnce = !!s.sitesOnce;                                   // v1.3: first site grant pulls the first spawn close
  s.v = SCHEMA;
  return s;
}

let cache = null;
let chain = Promise.resolve();
async function load() {
  if (cache) return cache;
  const { save } = await chrome.storage.local.get("save");
  if (save) cache = migrate(save);
  else {
    cache = freshState(Date.now());
    selfWrites++;
    await chrome.storage.local.set({ save: cache, sched: { nextSpawnAt: cache.nextSpawnAt } });
  }
  return cache;
}
// The SW is the single writer, but if the save changes underneath it (a restore, devtools, a test),
// drop the in-memory copy instead of writing a stale one back.
let selfWrites = 0;
chrome.storage.onChanged.addListener((c, area) => {
  if (area !== "local" || !c.save) return;
  if (selfWrites > 0) selfWrites--; else cache = null;
});
function mutate(fn) {
  const p = chain.then(async () => {
    const s = await load();
    const before = s.nextSpawnAt;
    const out = await fn(s);
    const w = { save: s };
    if (s.nextSpawnAt !== before) w.sched = { nextSpawnAt: s.nextSpawnAt };
    selfWrites++;
    await chrome.storage.local.set(w);
    return out;
  });
  chain = p.catch(() => {});
  return p;
}
function clock(s) {
  const n = Date.now();
  if (n > s.lastSeenMs) s.lastSeenMs = n;
  return n;
}
// A buff only counts if "now" is inside [at, until): a rolled-back clock can't stretch it.
const buffOn = (s, k, n) => { const b = s.buffs?.[k]; return !!b && n >= b.at && n < b.until; };
const routeOn = (s, n) => (s.route && n >= s.route.at && n < s.route.until ? ROUTES.find((r) => r.id === s.route.id) : null);
const buffLeft = (s, k, n) => (buffOn(s, k, n) ? s.buffs[k].until - n : 0);

const getEnc = async () => (await chrome.storage.session.get("enc")).enc || null;
const setEnc = (e) => chrome.storage.session.set({ enc: e });
const clearEnc = () => chrome.storage.session.remove("enc");

// ---------- sprites (sent as base64 so no web_accessible_resources are needed) ----------
const spriteCache = new Map();
async function spriteB64(path) {
  if (spriteCache.has(path)) return spriteCache.get(path);
  const buf = new Uint8Array(await (await fetch(chrome.runtime.getURL(path))).arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
  const b64 = btoa(bin);
  spriteCache.set(path, b64);
  return b64;
}
const monPath = (art, id) => `sprites/${art}/${id}.png`;
async function itemSprites(keys) {
  const out = {};
  for (const k of keys) out[k] = await spriteB64(`items/${ITEMS[k].sprite}.png`);
  return out;
}

// ---------- content script registration (optional host permission) ----------
// v1.3: site access can be everywhere (ORIGINS) or just some sites the player granted.
async function grantedOrigins() {
  try { return ((await chrome.permissions.getAll()).origins || []).filter((o) => /^(\*|https?):\/\//.test(o)); } catch { return []; }
}
async function allSites() {
  try { return await chrome.permissions.contains({ origins: ORIGINS }); } catch { return false; }
}
async function hasSites() { return (await grantedOrigins()).length > 0; }
// What the content scripts should match: everything, or exactly the granted sites.
async function siteMatches() { return (await allSites()) ? ORIGINS : await grantedOrigins(); }
// "*://*.x.com/*" -> "x.com" (for the popup's site list)
// Does a granted pattern list cover this page? (checked against real grants, not the popup's temporary activeTab access)
function covers(patterns, url) {
  let u; try { u = new URL(url); } catch { return false; }
  return patterns.some((p) => {
    const m = p.match(/^(\*|https?):\/\/([^/]+)\//); if (!m || (m[1] !== "*" && m[1] + ":" !== u.protocol)) return false;
    const h = m[2];
    return h === "*" || u.hostname === h || (h.startsWith("*.") && (u.hostname === h.slice(2) || u.hostname.endsWith(h.slice(1))));
  });
}
const hostOfPattern = (p) => (p.match(/^[^:]+:\/\/(?:\*\.)?([^/]+)\//) || [])[1] || "";
// IPs / single-label hosts get an exact pattern only (a "*." wildcard isn't valid for them).
const excludesFor = (blocked) => blocked.flatMap((h) => (/^[\d.]+$/.test(h) || !h.includes(".") ? [`*://${h}/*`] : [`*://${h}/*`, `*://*.${h}/*`]));
async function ensureRegistration() {
  const granted = await hasSites();
  const regs = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (!granted) {
    if (regs.length) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
    return false;
  }
  const s = await load();
  const def = { id: SCRIPT_ID, matches: await siteMatches(), excludeMatches: excludesFor(s.settings.blocked), js: ["loader.js"], runAt: "document_idle", allFrames: false, persistAcrossSessions: true };
  const apply = (d) => (regs.length ? chrome.scripting.updateContentScripts([d]) : chrome.scripting.registerContentScripts([d]));
  // Never let one bad exclude pattern switch spawns off everywhere: fall back to no excludes
  // (claim() still refuses blocked hosts).
  try { await apply(def); } catch { delete def.excludeMatches; await apply(def); }
  await registerBuddy(s);
  return true;
}
// The buddy script is only registered while a buddy is shown: zero cost otherwise.
async function registerBuddy(s, injectNow = false) {
  const want = !!s.buddy?.pid && !s.buddy.hidden && (await hasSites());
  const regs = await chrome.scripting.getRegisteredContentScripts({ ids: [BUDDY_ID] });
  if (!want) { if (regs.length) await chrome.scripting.unregisterContentScripts({ ids: [BUDDY_ID] }); return; }
  const def = { id: BUDDY_ID, matches: await siteMatches(), excludeMatches: excludesFor(s.settings.blocked), js: ["buddy.js"], runAt: "document_idle", allFrames: false, persistAcrossSessions: true };
  const apply = (d) => (regs.length ? chrome.scripting.updateContentScripts([d]) : chrome.scripting.registerContentScripts([d]));
  try { await apply(def); } catch { delete def.excludeMatches; await apply(def); }
  if (injectNow || !regs.length) {
    const tabs = await chrome.tabs.query({});
    await Promise.all(tabs.map((t) => (t.url && /^https?:/.test(t.url) && !isBlocked(hostOf(t.url), s.settings.blocked))
      ? chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["buddy.js"] }).catch(() => {}) : null));
  }
}
// Pages read the buddy from its own small storage key (never the whole save).
async function syncBuddy(s) {
  const b = s.buddy;
  const out = b.pid ? { pid: b.pid, name: NAMES[b.pid], shiny: b.shiny, hidden: b.hidden, pos: b.pos, sprite: await spriteB64(monPath(s.settings.art, b.pid)) } : null;
  await chrome.storage.local.set({ buddy: out });
}
// Tabs that were already open never got the content script: inject it now.
async function injectExisting() {
  if (!(await hasSites())) return;
  const s = await load();
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map((t) => {
    if (!t.url || !/^https?:/.test(t.url) || isBlocked(hostOf(t.url), s.settings.blocked)) return null;
    return chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["loader.js"] }).catch(() => {});
  }));
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await load();
  await ensureRegistration();
  if (reason === "install" || reason === "update") await injectExisting();
  // First run: open the welcome page so the site permission can be granted with one click.
  if (reason === "install" && !(await hasSites())) chrome.tabs.create({ url: "popup.html?welcome=1" });
});
chrome.runtime.onStartup.addListener(async () => {
  await ensureRegistration();
  // No restart farming: a browser restart never pulls the next spawn closer.
  await mutate((s) => { s.nextSpawnAt = Math.max(s.nextSpawnAt, Date.now() + ECON.restartMinMs); });
});
chrome.permissions.onAdded.addListener(async () => {
  await ensureRegistration();
  await injectExisting();
  // the first time any site access is granted, the first wild spawn comes within a minute
  await mutate((s) => { if (!s.sitesOnce) { s.sitesOnce = true; s.nextSpawnAt = Math.min(s.nextSpawnAt, Date.now() + rand(...ECON.firstSpawnMs)); } });
});
chrome.permissions.onRemoved.addListener(() => ensureRegistration());
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const e = await getEnc();
  if (e && e.tabId === tabId) await clearEnc();
});

// ---------- game logic ----------
// Tier odds. No route: the pack's global weights. On a route: the pack's routeOdds for D-A style tiers
// (only tiers the route actually has), legend tiers keep their global weight and come from the global pool.
function tierWeights(route) {
  return TIER_ORDER.map((t) => {
    if (!route || LEGEND_TIERS.includes(t)) return [t, TIERS[t].weight];
    return [t, route.ids.some((id) => TIER_OF[id] === t) ? (PACK.routeOdds?.[t] ?? TIERS[t].weight) : 0];
  });
}
function rollTier(route = null) {
  const w = tierWeights(route), total = w.reduce((a, [, x]) => a + x, 0);
  let r = Math.random() * total, a = 0;
  for (const [t, x] of w) { a += x; if (r < a) return t; }
  return TIER_LOW;
}
// SS/SSS (pack's legendGate) only show up once you've stamped enough routes; until then those rolls drop a tier.
function gateTier(s, t) {
  const G = LEGEND_GATE; if (!G || !G.tiers.includes(t)) return t;
  const stamped = ROUTES.filter((r) => s.stamps?.[r.id]).length;
  return stamped >= (G.stamps ?? 1) ? t : (TIERS[G.fallback] ? G.fallback : t);
}
const addRep = (s, k) => { if (REP && REP.delta?.[k]) s.rep = Math.min(100, Math.max(0, repOf(s) + REP.delta[k])); };
const hardBarFor = (t) => (HARD_BAR && HARD_BAR.tiers.includes(t) ? { shrink: HARD_BAR.shrink, minScale: HARD_BAR.minScale, drift: HARD_BAR.drift, fakeout: (HARD_BAR.fakeout || []).includes(t) } : null);
function tierInfo(t) { const { label, color, speed } = TIERS[t]; return { label, color, speed }; }
const totalBalls = (inv) => BALL_ORDER.reduce((n, b) => n + (inv[b] || 0), 0);
const uniqueCount = (s) => Object.values(s.dex).filter((d) => d.c > 0).length;
function nextGap(s, n) { return routeOn(s, n) ? rand(...ROUTE_GAP_MS) : buffOn(s, "lure", n) ? rand(...LURE_GAP_MS) : rand(...PACES[s.settings.pace].gapMs); }
// On a route: D-A come only from the route's own group; legend tiers come from the global pool.
// (A forced dev tier the route lacks falls back to the global pool.)
function pickPid(s, n, tier) {
  const r = routeOn(s, n);
  const pool = r && !LEGEND_TIERS.includes(tier) ? r.ids.filter((id) => TIER_OF[id] === tier) : [];
  return pick(pool.length ? pool : randomPool(tier));
}
const randomPool = (tier) => { const ids = TIERS[tier].ids.filter((id) => !TRAIT_ONLY.has(id)); return ids.length ? ids : TIERS[tier].ids; };
// What spawns on this page. A running route is strict (its group + global legends only).
// With no route: an undiscovered secret for this page/time wins; otherwise the tier is rolled as usual and,
// if the site is a habitat with someone of that tier, they show up HABITAT_CHANCE of the time.
function chooseSpawn(s, n, url, traits = {}) {
  const route = routeOn(s, n);
  let host = hostOf(url), path = pathOf(url), hour = new Date(n).getHours();
  if (DEV && s.debugHost) ({ host, path = "/", hour = hour, traits = traits } = s.debugHost);
  if (!route && s.stats.spawns > 0) {
    const sec = SECRETS.find((x) => !s.secrets[x.id] && TIER_OF[x.pid] && hostIn(host, x.hosts) && (!x.path || new RegExp(x.path).test(path)) && inHours(hour, x.hours));
    if (sec) return { pid: sec.pid, secret: sec.id, line: sec.line };
  }
  const tier = s.stats.spawns === 0 ? TIER_LOW : gateTier(s, rollTier(route));
  const traitPick = (key) => {
    const tr = PAGE_TRAITS[key]; if (!tr || !traits[key] || !(Math.random() < (tr.chance ?? 1))) return null;
    const pool = tr.ids.length === 1 ? tr.ids : tr.ids.filter((id) => TIER_OF[id] === tier);
    return pool.length ? { pid: pick(pool), habitat: !!tr.bonus, line: tr.line } : null;
  };
  if (!route && s.stats.spawns > 0) { const t = traitPick("notFound") || traitPick("paywall"); if (t) return t; }
  if (!route && !LEGEND_TIERS.includes(tier)) {
    const h = HABITATS.find((x) => hostIn(host, x.hosts));
    const pool = h ? h.ids.filter((id) => TIER_OF[id] === tier) : [];
    if (pool.length && Math.random() < HABITAT_CHANCE) return { pid: pick(pool), habitat: true, line: h.line };
    if (s.stats.spawns > 0) { const t = traitPick("dark"); if (t) return t; }
  }
  return { pid: pickPid(s, n, tier) };
}

// ---------- daily tasks ----------
function seeded(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) / 4294967296); }
function ensureTasks(s, n) {
  const today = dayKey(n);
  if (s.tasks.day === today) return;
  if (s.tasks.day && today < s.tasks.day) return; // clock went backwards: keep the newer day's tasks
  const r = seeded(today), pool = [...TASK_POOL], list = [], evs = new Set();
  while (list.length < 3 && pool.length) {
    const t = pool.splice(Math.floor(r() * pool.length), 1)[0];
    if (evs.has(t.ev)) continue; // three different kinds of goal
    evs.add(t.ev);
    list.push({ type: t.type, progress: 0, done: false });
  }
  s.tasks = { day: today, list };
}
const taskDef = (type) => TASK_POOL.find((t) => t.type === type);
// Advance tasks for game events; grant rewards; return what just completed (for the in-game toast).
function taskEvents(s, n, events) {
  ensureTasks(s, n);
  const done = [];
  for (const t of s.tasks.list) {
    const d = taskDef(t.type);
    if (!d || t.done || !events[d.ev]) continue;
    t.progress = Math.min(d.target, t.progress + events[d.ev]);
    if (t.progress >= d.target) { t.done = true; grant(s, d.reward); done.push({ label: d.label(), reward: d.reward }); }
  }
  return done;
}
function checkMilestones(s) {
  const u = uniqueCount(s), ms = [];
  for (const m of MILESTONES) if (u >= m.at && !s.milestones.includes(m.at)) { s.milestones.push(m.at); grant(s, m.reward); ms.push(m); }
  return ms;
}
// Route stamps: every D-A member of a route signed (legends never count toward a route).
function checkStamps(s) {
  const out = [];
  for (const r of ROUTES) {
    if (s.stamps[r.id] || !r.ids.length || !r.ids.every((id) => s.dex[id]?.c > 0)) continue;
    s.stamps[r.id] = Date.now(); grant(s, ROUTE_STAMP_REWARD); out.push({ id: r.id, name: r.name, reward: ROUTE_STAMP_REWARD });
  }
  return out;
}
function grant(s, reward) {
  for (const [k, v] of Object.entries(reward)) {
    if (k === "coins") { s.coins += v; s.stats.coinsEarned += v; } else s.inv[k] = (s.inv[k] || 0) + v;
  }
}

// Looks at the page once, only when a spawn is due: background darkness, 404-ness, paywall markers.
function detectTraits() {
  const lum = (c) => { const m = (c || "").match(/[\d.]+/g); if (!m || m.length < 3) return null; const [r, g, b, a = 1] = m.map(Number); return a < 0.5 ? null : (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
  let el = document.elementFromPoint(innerWidth / 2, innerHeight / 2), bg = null;
  while (el && bg == null) { bg = lum(getComputedStyle(el).backgroundColor); el = el.parentElement; }
  bg ??= lum(getComputedStyle(document.body || document.documentElement).backgroundColor) ?? lum(getComputedStyle(document.documentElement).backgroundColor) ?? 1;
  const head = `${document.title} | ${document.querySelector("h1")?.textContent || ""}`.slice(0, 300);
  const notFound = /\b404\b|page not found|^\s*not found\b|page (doesn['’]t|does not) exist|(couldn['’]t|can['’]t|cannot) find (that|this|the) page/i.test(head);
  const wall = document.querySelector('[class*="paywall" i],[id*="paywall" i],[class*="regwall" i],[data-testid*="paywall" i]');
  const text = (document.body?.textContent || "").slice(0, 300000);
  const paywall = !!(wall && wall.getClientRects().length) || /(subscribe|sign in|log in|create a free account) to (continue|keep) reading|you['’]ve reached your (free )?(article )?limit|(this|the) (article|story) is (only )?(available )?(for|to) (subscribers|members)|already a subscriber\?/i.test(text);
  return { dark: bg < 0.25, notFound, paywall };
}
async function pageTraits(tabId) {
  try { const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: detectTraits }); return r?.result || {}; } catch { return {}; }
}

async function claim(msg, sender) {
  const tabId = sender.tab?.id;
  if (tabId == null) return { wait: true };
  const pre = await load(), due = clock(pre) >= pre.nextSpawnAt - 500 && clock(pre) >= pre.snoozeUntil && !routeOn(pre, clock(pre));
  const traits = due ? await pageTraits(tabId) : {};
  const r = await mutate(async (s) => {
    const n = clock(s);
    if (n < s.snoozeUntil) return { wait: true };
    if (isBlocked(hostOf(sender.url), s.settings.blocked)) return { wait: true, blocked: true };
    const e = await getEnc();
    if (e && !e.done && n < e.expiresAt) return { wait: true };
    if (n < s.nextSpawnAt - 500) return { wait: true };
    s.nextSpawnAt = n + nextGap(s, n);
    const forced = DEV && (TIERS[s.debugTier] || TIER_OF[s.debugPid]);
    let { pid, habitat, secret, line } = forced ? {} : chooseSpawn(s, n, sender.url, traits);
    if (forced) { const tier = TIERS[s.debugTier] ? s.debugTier : TIER_LOW; pid = TIER_OF[s.debugPid] ? +s.debugPid : pickPid(s, n, tier); }
    s.debugTier = null; s.debugPid = null; // forced spawns apply once
    const enc = { id: crypto.randomUUID(), pid, tier: TIER_OF[pid], habitat: !!habitat, secret: secret || null, line: line || null, shiny: Math.random() < ECON.shinyChance, tabId, spawnedAt: n, expiresAt: n + ECON.despawnMs, engaged: false, done: false, misses: 0, breakouts: 0 };
    s.stats.spawns++;
    await setEnc(enc);
    return { enc, settings: { muted: s.settings.muted, art: s.settings.art } };
  });
  if (!r.enc) return r;
  try {
    if (!msg.hasGame) await chrome.scripting.executeScript({ target: { tabId, frameIds: [sender.frameId ?? 0] }, files: ["game.js"] });
    r.sprite = await spriteB64(monPath(r.settings.art, r.enc.pid));
    r.name = NAMES[r.enc.pid];
    r.t = tierInfo(r.enc.tier);
    return r;
  } catch (err) {
    await clearEnc();
    await mutate((s) => { s.nextSpawnAt = Date.now() + 30e3; });
    return { wait: true };
  }
}

// ---------- backup: export / import ----------
const BACKUP_FORMAT = "spawn-game-save";
async function exportSave() {
  const s = await load();
  return { format: BACKUP_FORMAT, v: SCHEMA, pack: PACK.id, game: PACK.gameName, exportedAt: Date.now(), save: s };
}
// Rebuild a save from untrusted JSON, keeping only known fields with sane types and ranges.
function sanitize(src, cur, n) {
  const int = (v, lo, hi, d = lo) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.floor(+v))) : d);
  const num = (v, d) => (Number.isFinite(+v) ? +v : d);
  const out = freshState(n);
  out.coins = int(src.coins, 0, 1e9); out.level = int(src.level, 1, ECON.maxLevel, 1); out.xp = int(src.xp, 0, 1e9);
  for (const k of ITEM_ORDER) out.inv[k] = int(src.inv?.[k], 0, 1e6);
  for (const [id, d] of Object.entries(src.dex || {})) {
    const i = int(id, 0, 1e6); if (i < 1 || i > TOTAL || !d) continue;
    const c = int(d.c, 0, 1e7); if (!c) continue;
    out.dex[i] = { c, s: int(d.s, 0, c), f: num(d.f, n) };
  }
  for (const k of Object.keys(out.stats)) if (k !== "lastCatchDay") out.stats[k] = int(src.stats?.[k], 0, 1e9);
  out.stats.lastCatchDay = /^\d{4}-\d{2}-\d{2}$/.test(src.stats?.lastCatchDay || "") ? src.stats.lastCatchDay : null;
  out.settings.muted = !!src.settings?.muted;
  if (SPRITE_SETS[src.settings?.art]) out.settings.art = src.settings.art;
  if (PACES[src.settings?.pace]) out.settings.pace = src.settings.pace;
  if (Array.isArray(src.settings?.blocked)) out.settings.blocked = [...new Set(src.settings.blocked.filter((h) => typeof h === "string" && /^([a-z0-9-]+\.)*[a-z0-9-]+$/.test(h)).slice(0, 300))];
  out.recent = (Array.isArray(src.recent) ? src.recent : []).filter((r) => out.dex[r?.pid]).slice(0, 12).map((r) => ({ pid: +r.pid, shiny: !!r.shiny, ts: num(r.ts, n) }));
  out.secrets = Object.fromEntries(Object.entries(src.secrets && typeof src.secrets === "object" ? src.secrets : {}).filter(([k]) => SECRETS.some((x) => x.id === k)).map(([k, v]) => [k, num(v, n)]));
  out.stamps = Object.fromEntries(Object.entries(src.stamps && typeof src.stamps === "object" ? src.stamps : {}).filter(([k]) => ROUTES.some((r) => r.id === k)).map(([k, v]) => [k, num(v, n)]));
  if (REP) out.rep = int(src.rep, 0, 100, REP.start ?? 50);
  const stp = STARTERS.find((x) => x.pid === +src.starter?.pid);
  out.starter = stp && out.dex[stp.pid] ? { pid: stp.pid, route: stp.route, at: num(src.starter.at, n) } : null;
  out.introSeen = !!src.introSeen || !!out.starter;
  out.milestones = (Array.isArray(src.milestones) ? src.milestones : []).map((x) => int(x, 0, 1e6)).filter((x) => MILESTONES.some((m) => m.at === x));
  const b = src.buddy || {};
  if (out.dex[b.pid]) Object.assign(out.buddy, { pid: +b.pid, shiny: !!b.shiny && out.dex[b.pid].s > 0, hidden: !!b.hidden, pos: b.pos && { x: Math.min(1, Math.max(0, num(b.pos.x, 1))), y: Math.min(1, Math.max(0, num(b.pos.y, 1))) }, earned: int(b.earned, 0, 1e9) });
  // Never let an import re-arm today's gift/timers or pull spawns closer.
  out.lastGiftMs = Math.max(cur.lastGiftMs, Math.min(num(src.lastGiftMs, 0), n));
  out.nextSpawnAt = cur.nextSpawnAt; out.lastSeenMs = Math.max(cur.lastSeenMs, n);
  out.masterBuys = cur.masterBuys; out.snoozeUntil = cur.snoozeUntil; out.tasks = cur.tasks; out.buffs = {};
  out.stats.spawns = Math.max(out.stats.spawns, 1); // an imported save is never a "first run"
  return out;
}
async function importSave({ data }) {
  if (!data || data.format !== BACKUP_FORMAT || typeof data.save !== "object") return { error: "That file isn't a backup from this game." };
  if (data.pack !== PACK.id) return { error: `That backup is from a different version (${String(data.game || data.pack).slice(0, 40)}).` };
  const out = await mutate(async (s) => {
    const clean = migrate(sanitize(data.save, s, Date.now()));
    for (const k of Object.keys(s)) delete s[k];
    Object.assign(s, clean);
    await syncBuddy(s);
    return { ok: true, dex: Object.keys(s.dex).length, coins: s.coins };
  });
  await registerBuddy(await load(), true);
  return out;
}

// ---------- buddy ----------
async function setBuddy({ pid }) {
  const out = await mutate(async (s) => {
    const d = s.dex[pid];
    if (!d || d.c < 1) return { error: "Catch it first" };
    s.buddy.pid = +pid; s.buddy.shiny = d.s > 0; s.buddy.hidden = false; s.buddy.mins = 0;
    await syncBuddy(s);
    return { ok: true };
  });
  if (out.ok) await registerBuddy(await load(), true);
  return out;
}
async function buddyHide({ hidden }) {
  const out = await mutate(async (s) => { if (!s.buddy.pid) return { error: "No buddy" }; s.buddy.hidden = !!hidden; await syncBuddy(s); return { ok: true }; });
  if (out.ok) await registerBuddy(await load(), !hidden);
  return out;
}
async function buddyPos({ x, y, reset }) {
  return mutate(async (s) => {
    if (!s.buddy.pid) return { error: "No buddy" };
    const c = (v) => Math.min(1, Math.max(0, +v || 0));
    s.buddy.pos = reset ? null : { x: c(x), y: c(y) };
    await syncBuddy(s);
    return { ok: true };
  });
}
// Called by a visible page every ~5 min that had real input. Deduped across tabs/windows.
async function buddyTick() {
  return mutate((s) => {
    const n = clock(s), b = s.buddy;
    if (!b.pid || b.hidden) return { ok: false };
    if (b.lastTick > n || n - b.lastTick < BUDDY.tickMs * 0.9) return { ok: false, dup: true };
    b.lastTick = n;
    b.mins += BUDDY.tickMs / 60e3;
    const today = dayKey(n);
    if (b.day !== today) { b.day = today; b.dayCoins = 0; }
    if (b.mins < BUDDY.rewardEveryMin) return { ok: true, mins: b.mins };
    b.mins -= BUDDY.rewardEveryMin;
    const coins = Math.max(0, Math.min(BUDDY.coins, BUDDY.dailyCoinCap - b.dayCoins));
    if (!coins) return { ok: true, capped: true, mins: b.mins };
    b.dayCoins += coins; b.earned += coins;
    s.coins += coins; s.stats.coinsEarned += coins;
    s.xp += BUDDY.xp;
    while (s.level < ECON.maxLevel && s.xp >= xpForLevel(s.level)) { s.xp -= xpForLevel(s.level); s.level++; }
    return { ok: true, reward: { coins, xp: BUDDY.xp }, mins: b.mins };
  });
}

// ---------- spawn status for the popup ("why isn't anything spawning?") ----------
async function activeTab() {
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t || null;
}
async function diagnose() {
  const s = await load(), n = Date.now();
  const tab = await activeTab();
  const url = tab?.url || "";
  const d = { permission: false, anySites: await hasSites(), registered: false, url, host: hostOf(url), injectable: /^https?:\/\//.test(url), blocked: false, snoozed: s.snoozeUntil > n, loader: false, nextSpawnAt: s.nextSpawnAt, now: n };
  d.registered = (await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] })).length > 0;
  d.permission = d.injectable ? covers(await grantedOrigins(), url) : d.anySites;
  d.blocked = isBlocked(d.host, s.settings.blocked);
  if (tab && d.injectable && d.permission) {
    try { [{ result: d.loader }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => !!globalThis.__pkbL }); }
    catch (e) { d.injectError = String(e?.message || e); d.injectable = false; }
  }
  d.status = !d.permission ? "no-permission"
    : !d.injectable ? "not-injectable"
    : d.blocked ? "blocked"
    : d.snoozed ? "snoozed"
    : !d.loader ? "no-loader"
    : "ok";
  return d;
}
// Re-inject the spawn script into the active tab (e.g. a tab opened before access was granted).
async function fixTab() {
  const tab = await activeTab();
  if (!tab || !/^https?:/.test(tab.url || "")) return { error: "Can't run on this page." };
  try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["loader.js"] }); return { ok: true }; }
  catch (e) { return { error: String(e?.message || e) }; }
}
// Dev: put a spawn on the active tab right now, skipping focus/typing checks, and report any failure.
async function spawnHere({ tier, pid: wantPid }) {
  const d = await diagnose();
  if (d.status !== "ok" && d.status !== "no-loader" && d.status !== "snoozed") return { error: d.status, diag: d };
  const tab = await activeTab();
  await clearEnc();
  const r = await mutate(async (s) => {
    const n = clock(s);
    const t = DEV && TIER_OF[wantPid] ? TIER_OF[wantPid] : TIERS[tier] ? tier : rollTier();
    const pid = DEV && TIER_OF[wantPid] ? +wantPid : pick(randomPool(t));
    const enc = { id: crypto.randomUUID(), pid, tier: t, shiny: Math.random() < ECON.shinyChance, tabId: tab.id, spawnedAt: n, expiresAt: n + ECON.despawnMs, engaged: false, done: false, misses: 0, breakouts: 0 };
    s.stats.spawns++;
    await setEnc(enc);
    return { enc, settings: { muted: s.settings.muted, art: s.settings.art } };
  });
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["loader.js"] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["game.js"] });
    r.sprite = await spriteB64(monPath(r.settings.art, r.enc.pid));
    r.name = NAMES[r.enc.pid];
    r.t = tierInfo(r.enc.tier);
    // Delay so the popup has closed and the page is back in focus when it pops in.
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, args: [r], func: (r) => setTimeout(() => globalThis.__pkbGame?.spawn(r), 600) });
    return { ok: true, name: r.name };
  } catch (e) {
    await clearEnc();
    return { error: String(e?.message || e) };
  }
}

// v1.3: a practice signing right on the welcome page, before any site access is asked for.
// Only from the extension's own tab, only after the starter pick and before the first real catch.
async function practice(msg, sender) {
  const tabId = sender.tab?.id;
  if (tabId == null || !sender.url?.startsWith(chrome.runtime.getURL(""))) return { error: "Open the welcome page to practice." };
  const r = await mutate(async (s) => {
    const n = clock(s);
    if (!s.starter) return { error: "Pick your first signing first." };
    if (s.stats.caught > 0) return { error: "You've already signed someone. Go find them in the wild!" };
    const e = await getEnc();
    if (e && !e.done && n < e.expiresAt && e.tabId !== tabId) return { error: "Someone is already out there." };
    const home = ROUTES.find((x) => x.id === s.starter.route);
    const pool = (home?.ids || []).filter((id) => TIER_OF[id] === TIER_LOW && !TRAIT_ONLY.has(id));
    const pid = pick(pool.length ? pool : randomPool(TIER_LOW));
    const enc = { id: crypto.randomUUID(), pid, tier: TIER_OF[pid], shiny: false, practice: true, tabId, spawnedAt: n, expiresAt: n + ECON.engagedTtlMs, engaged: false, done: false, misses: 0, breakouts: 0 };
    s.stats.spawns++;
    await setEnc(enc);
    return { enc, settings: { muted: s.settings.muted, art: s.settings.art } };
  });
  if (!r.enc) return r;
  r.sprite = await spriteB64(monPath(r.settings.art, r.enc.pid));
  r.name = NAMES[r.enc.pid];
  r.t = tierInfo(r.enc.tier);
  return r;
}

async function engage({ encId }, sender) {
  const out = await mutate(async (s) => {
    const n = clock(s);
    const e = await getEnc();
    if (!e || e.id !== encId || e.done || e.tabId !== sender.tab?.id || n > e.expiresAt + 2000) return { gone: true };
    const tutorial = s.stats.engaged < TUTORIAL_ENCOUNTERS && !e.engaged;
    if (!e.engaged) { e.engaged = true; s.stats.engaged++; e.tutorial = tutorial || s.stats.caught === 0; }
    ensureTasks(s, n);
    e.expiresAt = n + ECON.engagedTtlMs;
    await setEnc(e);
    let gift = 0, rescue = 0;
    // Daily gift: ≥20h since the last one. A clock rolled back simply gets nothing.
    if (n - s.lastGiftMs >= ECON.dailyGiftMinGapMs) { s.lastGiftMs = n; s.inv.b1 += ECON.dailyGiftBalls; gift = ECON.dailyGiftBalls; }
    if (totalBalls(s.inv) === 0) { s.inv.b1 += ECON.rescueBalls; rescue = ECON.rescueBalls; }
    return { inv: { ...s.inv }, gift, rescue, coins: s.coins, level: s.level, misses: e.misses, boost: buffLeft(s, "boost", n), tutorial, line: e.line, habitat: e.habitat, rep: repOf(s), hard: hardBarFor(e.tier) };
  });
  if (!out.gone) out.sprites = await itemSprites([...BALL_ORDER, ...BERRY_ORDER, "boost"]);
  return out;
}

async function doThrow({ encId, ball, q, berry }, sender) {
  return mutate(async (s) => {
    const n = clock(s);
    const e = await getEnc();
    if (!e || e.id !== encId || e.done || !e.engaged || e.tabId !== sender.tab?.id) return { gone: true };
    if (!BALLS[ball] || !(s.inv[ball] > 0)) return { noBall: true, inv: { ...s.inv } };
    const pc = pitchCheck(e.pid, e.tier, repOf(s), ball);
    if (!pc.ok) return { blocked: true, need: pc.need, why: pc.why, rep: repOf(s), inv: { ...s.inv } }; // nothing spent
    s.inv[ball]--; s.stats.throws++;
    const t = TIERS[e.tier];
    const tq = THROW_BY_Q[q];
    if (!tq) { // missed the target: the treat stays in the bag
      e.misses++; await setEnc(e); addRep(s, "miss");
      return { result: "miss", inv: { ...s.inv }, out: totalBalls(s.inv) === 0, misses: e.misses, rep: repOf(s) };
    }
    if (q === "excellent") s.stats.excellent++;
    if (q === "excellent" || q === "great") addRep(s, q);
    e.hits = (e.hits || 0) + 1;
    const ev = { excellent: q === "excellent" ? 1 : 0, good: q === "excellent" || q === "great" ? 1 : 0 };
    let bm = 1;
    if (berry && BERRIES[berry] && s.inv[berry] > 0) { s.inv[berry]--; s.stats.berries++; bm = BERRIES[berry].mult; ev.treat = 1; }
    let p = ball === "b4" ? 1 : 1 - Math.pow(1 - t.base, BALLS[ball].mult * pc.mult * tq.mult * bm);
    if (s.stats.caught === 0 && e.tutorial) p = 1; // your very first catch always works
    const roll = Math.random();
    if (roll < p) {
      e.done = true; await clearEnc();
      const lines = [];
      let coins = t.coins; lines.push([`${t.label} catch`, t.coins]);
      if (tq.coins) { coins += tq.coins; lines.push([`${q[0].toUpperCase() + q.slice(1)} throw`, tq.coins]); }
      let xp = t.xp + tq.xp;
      const d = s.dex[e.pid] || (s.dex[e.pid] = { c: 0, s: 0, f: n });
      const isNew = d.c === 0;
      d.c++; if (e.shiny) { d.s++; s.stats.shinies++; coins += ECON.shinyCoins; lines.push(["Shiny!", ECON.shinyCoins]); }
      if (isNew) { coins += ECON.newDexCoins; xp += ECON.newDexXp; lines.push([PACK.text.newEntryLine, ECON.newDexCoins]); }
      const today = dayKey(n), st = s.stats;
      if (!st.lastCatchDay || today > st.lastCatchDay) {
        const yest = dayKey(n - 864e5);
        st.streak = st.lastCatchDay === yest ? st.streak + 1 : 1;
        st.bestStreak = Math.max(st.bestStreak, st.streak);
        st.lastCatchDay = today;
        const sc = Math.min(ECON.streakCoinsCap, st.streak * ECON.streakCoinsPerDay);
        coins += sc; lines.push([`Day ${st.streak} streak`, sc]);
      }
      if (e.habitat) { const hb = Math.round(coins * HABITAT_BONUS); coins += hb; lines.push([PACK.text.habitatBonus || "Habitat bonus", hb]); }
      const boost = buffOn(s, "boost", n);
      if (boost) { lines.push([ITEMS.boost.name, coins]); coins *= 2; xp *= 2; }
      s.coins += coins; st.coinsEarned += coins; st.caught++;
      s.xp += xp;
      const startLv = s.level;
      while (s.level < ECON.maxLevel && s.xp >= xpForLevel(s.level)) { s.xp -= xpForLevel(s.level); s.level++; }
      // collection milestones (unique species)
      const ms = isNew ? checkMilestones(s) : [];
      let secret = null;
      if (e.secret && !s.secrets[e.secret] && SECRETS.some((x) => x.id === e.secret)) {
        s.secrets[e.secret] = n; grant(s, SECRET_REWARD);
        secret = { id: e.secret, found: Object.keys(s.secrets).length, total: SECRETS.length, reward: SECRET_REWARD };
      }
      const stamps = checkStamps(s); // any catch, so groups finished before stamps existed still pay out
      const tasks = taskEvents(s, n, { ...ev, catch: 1, rare: RARE_PLUS.includes(e.tier) ? 1 : 0, new: isNew ? 1 : 0, firstball: e.hits === 1 && !e.misses ? 1 : 0 });
      s.recent.unshift({ pid: e.pid, shiny: e.shiny, ts: n }); s.recent.length = Math.min(s.recent.length, 12);
      return { result: "caught", shakes: 3, coins, lines, xp, boost, isNew, levelUp: s.level > startLv ? s.level : 0, milestones: ms, stamps, secret, tasks, inv: { ...s.inv }, total: s.coins, rep: repOf(s) };
    }
    const margin = (roll - p) / (1 - p);
    const shakes = margin < 0.25 ? 3 : margin < 0.6 ? 2 : 1;
    e.breakouts++;
    const tasks = taskEvents(s, n, ev);
    const fleeP = (e.tier === TIER_TOP && e.breakouts === 1) || e.tutorial ? 0 : Math.min(0.95, (CHAR_FLEE[e.pid] ?? t.flee) * repFleeMult(repOf(s)));
    if (Math.random() < fleeP) {
      e.done = true; await clearEnc(); s.stats.fled++; addRep(s, "fled");
      return { result: "fled", shakes, tasks, inv: { ...s.inv }, rep: repOf(s) };
    }
    await setEnc(e);
    return { result: "broke", shakes, tasks, inv: { ...s.inv }, out: totalBalls(s.inv) === 0, misses: e.misses, rep: repOf(s) };
  });
}

async function endEnc({ encId, why }) {
  return mutate(async (s) => {
    const e = await getEnc();
    if (!e || e.id !== encId) return { ok: true };
    if (why === "despawn" && e.engaged) return { ok: false };
    await clearEnc();
    if (why === "run") { s.stats.ran++; if (e.engaged) addRep(s, "ran"); } else s.stats.missed++;
    return { ok: true };
  });
}

// ---------- popup intents ----------
async function getState() {
  let s = await load();
  if (s.tasks.day !== dayKey(Date.now())) await mutate((x) => ensureTasks(x, Date.now()));
  s = await load();
  const n = Date.now();
  return {
    save: s, sites: await hasSites(), allSites: await allSites(), siteHosts: [...new Set((await grantedOrigins()).map(hostOfPattern).filter((h) => h && h !== "*"))].sort(), dev: DEV, xpNeed: xpForLevel(s.level), now: n, enc: await getEnc(),
    buffs: { lure: buffLeft(s, "lure", n), boost: buffLeft(s, "boost", n) },
    route: routeOn(s, n) ? { id: s.route.id, left: s.route.until - n } : null,
    total: TOTAL, milestoneAts: MILESTONES.map((m) => m.at), sets: Object.keys(SPRITE_SETS),
    masterThisWeek: s.masterBuys.filter((t) => n - t < 7 * 864e5 && t <= n).length,
    tasks: (s.tasks.day === dayKey(n) ? s.tasks.list : []).map((t) => { const d = taskDef(t.type); return { label: d.label(), target: d.target, progress: t.progress, done: t.done, reward: d.reward }; }),
  };
}

async function buy({ id, n: count = 1 }) {
  const entry = STORE.find((x) => x.id === id);
  count = Math.max(1, Math.min(99, count | 0));
  if (!entry) return { error: "unknown item" };
  return mutate((s) => {
    const n = clock(s);
    if (s.level < entry.level) return { error: `Unlocks at Lv ${entry.level}` };
    if (entry.weekly) {
      s.masterBuys = s.masterBuys.filter((t) => n - t < 7 * 864e5 && t <= n);
      if (s.masterBuys.length + count > entry.weekly) return { error: "Weekly limit reached" };
    }
    const cost = entry.price * count;
    if (s.coins < cost) return { error: "Not enough coins" };
    s.coins -= cost; s.stats.coinsSpent += cost;
    s.inv[entry.item] = (s.inv[entry.item] || 0) + entry.qty * count;
    if (entry.weekly) for (let i = 0; i < count; i++) s.masterBuys.push(n);
    return { ok: true, coins: s.coins, got: entry.qty * count, item: entry.item };
  });
}

async function useItem({ item }) {
  if (item !== "lure" && item !== "boost") return { error: "Can't use that here" };
  return mutate((s) => {
    const n = clock(s);
    if (buffOn(s, item, n)) return { error: "Already active" };
    if (!(s.inv[item] > 0)) return { error: "None left" };
    s.inv[item]--;
    s.buffs[item] = { at: n, until: n + BUFF_MS };
    if (item === "lure" && n >= s.snoozeUntil) s.nextSpawnAt = Math.min(s.nextSpawnAt, n + rand(20e3, 60e3));
    return { ok: true, until: n + BUFF_MS };
  });
}

// Route mode: free to start, runs ROUTE_MS. id null ends the current route.
async function setRoute({ id }) {
  return mutate((s) => {
    const n = clock(s);
    if (!id) { s.route = null; s.nextSpawnAt = Math.max(s.nextSpawnAt, n + rand(...ROUTE_GAP_MS)); return { ok: true }; }
    if (!ROUTES.some((r) => r.id === id)) return { error: "Unknown route" };
    if (!routeUnlocked(s.stamps, id, s.starter?.route)) return { error: "Route locked. Stamp another route to open it." };
    s.route = { id, at: n, until: n + ROUTE_MS };
    if (n >= s.snoozeUntil) s.nextSpawnAt = Math.min(s.nextSpawnAt, n + rand(10e3, 30e3));
    return { ok: true, until: s.route.until };
  });
}

// v1.2 onboarding: pick a first signing once. They join the Rolodex, become your buddy, and open their campus route.
async function pickStarter({ pid }) {
  const out = await mutate(async (s) => {
    const n = clock(s);
    if (s.starter) return { error: "You already picked a first signing." };
    const st = STARTERS.find((x) => x.pid === +pid);
    if (!st || !TIER_OF[st.pid]) return { error: "Not a starter" };
    s.starter = { pid: st.pid, route: st.route, at: n }; s.introSeen = true;
    if (s.stats.spawns === 0 && n >= s.snoozeUntil) s.nextSpawnAt = Math.min(s.nextSpawnAt, n + rand(...ECON.firstSpawnMs)); // first spawn soon after the pick
    const d = s.dex[st.pid] || (s.dex[st.pid] = { c: 0, s: 0, f: n });
    d.c++;
    s.recent.unshift({ pid: st.pid, shiny: false, ts: n }); s.recent.length = Math.min(s.recent.length, 12);
    checkMilestones(s); checkStamps(s);
    s.buddy.pid = st.pid; s.buddy.shiny = false; s.buddy.hidden = false; s.buddy.mins = 0;
    await syncBuddy(s);
    return { ok: true, pid: st.pid, route: st.route };
  });
  if (out.ok) await registerBuddy(await load(), true);
  return out;
}
const introSeen = () => mutate((s) => { s.introSeen = true; return { ok: true }; });

async function transfer({ pid }) {
  return mutate((s) => {
    let k = 0;
    const ids = pid ? [pid] : Object.keys(s.dex);
    for (const id of ids) {
      const d = s.dex[id]; if (!d) continue;
      const keep = Math.max(1, d.s); // never transfer your last one, never transfer shinies
      const x = Math.max(0, d.c - keep);
      d.c -= x; k += x;
    }
    const coins = k * TRANSFER_COINS;
    s.coins += coins; s.stats.coinsEarned += coins; s.stats.transferred += k;
    return { ok: true, transferred: k, coins };
  });
}

async function snooze({ minutes, until }) {
  return mutate((s) => {
    const n = clock(s);
    if (minutes === 0) { s.snoozeUntil = 0; s.nextSpawnAt = Math.max(Math.min(s.nextSpawnAt, n + rand(...ECON.firstSpawnMs)), n + 5e3); return { ok: true, snoozeUntil: 0 }; }
    let t = n + (minutes || 60) * 60e3;
    if (until === "tomorrow") { const d = new Date(n); d.setHours(24, 0, 0, 0); d.setHours(8); t = d.getTime(); }
    s.snoozeUntil = t;
    s.nextSpawnAt = Math.max(s.nextSpawnAt, t + rand(20e3, 60e3));
    return { ok: true, snoozeUntil: t };
  });
}

async function blockSite({ host, on }) {
  host = (host || "").toLowerCase().replace(/^www\./, "").trim();
  if (!/^([a-z0-9-]+\.)*[a-z0-9-]+$/.test(host)) return { error: "Not a website" };
  const out = await mutate((s) => {
    const b = s.settings.blocked.filter((h) => h !== host);
    if (on) b.push(host);
    s.settings.blocked = b;
    return { ok: true, blocked: [...b] };
  });
  await ensureRegistration();
  return out;
}

async function setSetting({ key, value }) {
  return mutate((s) => {
    if (key === "muted") s.settings.muted = !!value;
    if (key === "art" && SPRITE_SETS[value]) s.settings.art = value;
    if (key === "pace" && PACES[value]) {
      const n = Date.now(), [lo, hi] = PACES[value].gapMs;
      s.settings.pace = value;
      if (s.nextSpawnAt - n > hi) s.nextSpawnAt = n + rand(lo, hi); // don't make people wait out the old, slower gap
    }
    return { settings: { ...s.settings } };
  }).then(async (r) => { if (key === "art") await syncBuddy(await load()); return r; });
}

async function debug(msg) {
  if (!DEV) return { error: "dev only" };
  if (msg.op === "spawn") { await clearEnc(); return mutate((s) => { s.debugTier = msg.tier || null; s.debugPid = msg.pid || null; s.snoozeUntil = 0; s.nextSpawnAt = Date.now(); return { ok: true }; }); }
  if (msg.op === "due") return mutate((s) => { s.nextSpawnAt = Date.now(); return { ok: true }; });
  if (msg.op === "pause") return mutate((s) => { s.nextSpawnAt = Date.now() + 3600e3; return { ok: true }; });
  if (msg.op === "coins") return mutate((s) => { s.coins += msg.amount || 500; return { ok: true }; });
  if (msg.op === "balls") return mutate((s) => { for (const b of BALL_ORDER) s.inv[b] += b === "b4" ? 1 : 20; s.inv.t1 += 5; s.inv.t2 += 2; return { ok: true }; });
  if (msg.op === "items") return mutate((s) => { s.inv.lure += 1; s.inv.boost += 1; return { ok: true }; });
  if (msg.op === "level") return mutate((s) => { s.level = Math.min(40, s.level + 5); return { ok: true }; });
  if (msg.op === "dex") return mutate((s) => { // fill random uncaught species (for testing the collection / milestones)
    const want = msg.count || 9; let k = 0;
    const skip = msg.except ? [+msg.except] : LEGEND_TIERS.flatMap((t) => TIERS[t].ids);
    for (let id = 1; id <= TOTAL && k < want; id++) if (!s.dex[id] && !skip.includes(id)) { s.dex[id] = { c: 1 + (Math.random() < 0.4 ? 2 : 0), s: 0, f: Date.now() }; k++; }
    checkMilestones(s);
    return { ok: true };
  });
  if (msg.op === "sample") return mutate((s) => { // roll n spawns without spawning anything (route/odds testing)
    const n = Date.now(), out = { tiers: {}, pids: {} };
    for (let i = 0; i < (msg.n || 1000); i++) { const t = gateTier(s, rollTier(routeOn(s, n))), pid = pickPid(s, n, t); out.tiers[t] = (out.tiers[t] || 0) + 1; out.pids[pid] = (out.pids[pid] || 0) + 1; }
    out.tierOf = Object.fromEntries(Object.keys(out.pids).map((p) => [p, TIER_OF[p]]));
    return out;
  });
  if (msg.op === "fakeHost") return mutate((s) => { s.debugHost = msg.host ? { host: msg.host, path: msg.path || "/", ...(msg.hour != null ? { hour: msg.hour } : {}), ...(msg.traits ? { traits: msg.traits } : {}) } : null; return { ok: true }; });
  if (msg.op === "choose") return mutate((s) => { const n = Date.now(), out = { pids: {}, habitat: 0, secret: {} }; s.stats.spawns ||= 1;
    for (let i = 0; i < (msg.n || 1000); i++) { const c = chooseSpawn(s, n, msg.url || "https://example.com/", msg.traits || {}); out.pids[c.pid] = (out.pids[c.pid] || 0) + 1; if (c.habitat) out.habitat++; if (c.secret) out.secret[c.secret] = (out.secret[c.secret] || 0) + 1; }
    return out; });
  if (msg.op === "traits") { const [t] = await chrome.tabs.query({ url: msg.url }); return t ? pageTraits(t.id) : { error: "no tab" }; }
  if (msg.op === "routePool") { const s = await load(), r = msg.id ? ROUTES.find((x) => x.id === msg.id) : routeOn(s, Date.now()); return { ids: r ? r.ids : [] }; }
  if (msg.op === "catchIds") return mutate((s) => { for (const id of msg.ids || []) if (id >= 1 && id <= TOTAL) s.dex[id] ??= { c: 1, s: 0, f: Date.now() }; return { ok: true }; });
  if (msg.op === "empty") return mutate((s) => { for (const b of BALL_ORDER) s.inv[b] = 0; return { ok: true }; });
  if (msg.op === "reset") { await chrome.storage.local.clear(); await clearEnc(); cache = null; await load(); await ensureRegistration(); return { ok: true }; }
  if (msg.op === "buddyTick") return mutate((s) => { s.buddy.lastTick = 0; s.buddy.mins = BUDDY.rewardEveryMin - BUDDY.tickMs / 60e3; return { ok: true }; });
  return { error: "unknown op" };
}

const HANDLERS = {
  claim, engage, throw: doThrow,
  run: (m) => endEnc({ ...m, why: "run" }),
  despawn: (m) => endEnc({ ...m, why: "despawn" }),
  state: getState, setting: setSetting, route: setRoute, debug: __DEV__ ? debug : () => ({ error: "dev only" }), buy, use: useItem, transfer, snooze, block: blockSite,
  diagnose, fixTab, spawnHere: __DEV__ ? spawnHere : () => ({ error: "dev only" }),
  setBuddy, buddyHide, buddyPos, buddyTick, exportSave, importSave, pickStarter, introSeen, practice,
};
// Intents a content script (running on a website) is allowed to send.
const FROM_PAGE = new Set(["claim", "engage", "throw", "run", "despawn", "setting", "buddyTick", "buddyPos", "buddyHide"]);
chrome.runtime.onMessage.addListener((msg, sender, send) => {
  const h = msg && HANDLERS[msg.type];
  if (!h) return false;
  const fromExtPage = !!sender.url && sender.url.startsWith(chrome.runtime.getURL(""));
  if (!fromExtPage && (!FROM_PAGE.has(msg.type) || (msg.type === "setting" && msg.key !== "muted"))) { send({ error: "denied" }); return false; }
  Promise.resolve(h(msg, sender)).then(send, (e) => send({ error: String(e?.message || e) }));
  return true;
});

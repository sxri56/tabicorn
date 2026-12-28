import { NAMES, TIERS, TIER_ORDER, TIER_OF, ITEMS, ITEM_ORDER, STORE, MILESTONES, TRANSFER_COINS, BUDDY, PACK, TOTAL, SPRITE_SETS, PACES, PACE_ORDER, ROUTES, CHAIN_ROUTES, ROUTE_MS, routesUnlocked, routeUnlocked, SECRETS, STARTERS, ONBOARDING, SITE_PACK, sitePatterns } from "./data.js";

const $ = (id) => document.getElementById(id);
const ORIGINS = ["http://*/*", "https://*/*"];
const welcome = new URLSearchParams(location.search).has("welcome");
if (welcome) document.body.classList.add("welcome");
const send = (m) => chrome.runtime.sendMessage(m);
function el(tag, cls, text, attrs) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (attrs) for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}
const img = (src, cls, alt = "") => el("img", cls, null, { src, alt });
const itemImg = (k, cls = "ico") => img(`items/${ITEMS[k].sprite}.png`, cls, ITEMS[k].name);
const pad3 = (n) => String(n).padStart(3, "0");
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
function fmtWait(ms) {
  if (ms <= 0) return "any moment now";
  const m = Math.round(ms / 60000);
  return m < 1 ? "under a minute" : m < 90 ? `~${m} min` : `~${Math.round(m / 60)} h`;
}

let obStep = 0; // onboarding: which guide step is showing
let justPicked = false, practiceSkipped = false; // show the "spawns are on" card once, right after the first signing
let st = null, tab = welcome ? "trainer" : (localStorage.getItem("pkbTab") || "trainer");
let dexFilter = "all", selected = null, currentHost = "";
const openRegions = new Set();

// ---------- tabs ----------
function showTab(t) {
  tab = t;
  try { localStorage.setItem("pkbTab", t); } catch {}
  for (const b of $("tabs").children) b.classList.toggle("on", b.dataset.tab === t);
  for (const s of document.querySelectorAll(".tab")) s.hidden = s.id !== "tab-" + t;
  render();
}
$("tabs").addEventListener("click", (e) => { if (e.target.dataset.tab) showTab(e.target.dataset.tab); });

// ---------- spawn status for the current tab ----------
const STATUS_TEXT = {
  "no-permission": (d) => (d.anySites ? `${PACK.gameName} isn't on ${d.host} yet.` : "Site access is off. Pick where they show up above."),
  "not-injectable": () => "Chrome doesn't let extensions draw on this page (chrome:// pages, New Tab, Web Store, PDFs). Switch to a normal website.",
  blocked: (d) => `${d.host} is on your blocked list.`,
  snoozed: () => "Spawns are snoozed.",
  "no-loader": () => `This tab was open before ${PACK.gameName} had access, so it can't spawn yet.`,
};
let diag = null;
async function checkStatus() {
  try { diag = await send({ type: "diagnose" }); } catch { return; }
  const box = $("status"); box.textContent = ""; box.hidden = false;
  const d = diag;
  if (d.status === "ok") {
    box.className = "status good";
    box.append(el("span", null, `✓ ${PACK.creatures} can appear on ${d.host}`));
    return;
  }
  box.className = "status warn";
  box.append(el("span", null, STATUS_TEXT[d.status]?.(d) || d.status));
  const act = (label, fn) => { const b = el("button", "btn sm", label); b.addEventListener("click", async () => { await fn(); await refresh(); checkStatus(); }); box.append(b); };
  if (d.status === "blocked") act("Unblock", () => send({ type: "block", host: d.host, on: false }));
  if (d.status === "snoozed") act("Resume", () => send({ type: "snooze", minutes: 0 }));
  if (d.status === "no-loader") act("Fix this tab", () => send({ type: "fixTab" }));
  if (d.status === "no-permission") {
    if (!d.anySites || !d.injectable || !d.host) { box.hidden = true; return; } // the big card handles first access
    act("Play on this site", () => chrome.permissions.request({ origins: sitePatterns(d.host) })); // one-site prompt
  }
}

// ---------- render ----------
async function refresh() { st = await send({ type: "state" }); render(); }
function render() {
  if (!st) return;
  const s = st.save;
  // v1.2: until the first signing is picked, the guide is the only thing on screen (welcome tab and popup alike)
  const gated = !!ONBOARDING && STARTERS.length > 0 && !s.starter;
  document.body.classList.toggle("gated", gated);
  renderOnboard(s);
  const practicing = renderPractice(s, gated);
  $("perm").hidden = st.sites || gated || practicing;
  renderPerm();
  renderReady();
  $("devBadge").hidden = $("devtools").hidden = !st.dev;
  $("hdrCoins").textContent = s.coins.toLocaleString();
  ({ trainer: renderTrainer, dex: renderDex, store: renderStore, bag: renderBag, settings: renderSettings })[tab]?.(s);
}

function renderTrainer(s) {
  $("lv").textContent = s.level;
  $("xpfill").style.width = Math.min(100, (100 * s.xp) / st.xpNeed) + "%";
  $("xptxt").textContent = `${s.xp.toLocaleString()}/${st.xpNeed.toLocaleString()} XP`;
  const uniq = Object.values(s.dex).filter((d) => d.c > 0).length;
  const reached = MILESTONES.filter((m) => s.milestones.includes(m.at));
  $("trainerTitle").textContent = reached.length ? `★ ${reached[reached.length - 1].title}` : "";
  $("dexCount").textContent = `${uniq}/${TOTAL}`;
  $("caught").textContent = s.stats.caught;
  $("shinies").textContent = s.stats.shinies;
  $("streak").textContent = s.stats.streak + "d";
  renderRep(s);
  renderBuffs();
  renderRoutes();
  renderTasks();
  renderBuddy(s);
  const rec = $("recent");
  if (s.recent.length) {
    rec.textContent = "";
    for (const r of s.recent) { const i = img(`sprites/${s.settings.art}/${r.pid}.png`, r.shiny ? "shiny" : "", NAMES[r.pid]); i.title = NAMES[r.pid]; rec.append(i); }
  }
  const next = MILESTONES.find((m) => !s.milestones.includes(m.at));
  const ms = $("milestone"); ms.textContent = "";
  if (next) {
    const bar = el("div", "xpbar wide"); const fill = el("i"); fill.style.width = (100 * Math.min(uniq, next.at)) / next.at + "%"; bar.append(fill);
    const rw = Object.entries(next.reward).map(([k, v]) => (k === "coins" ? `${v} coins` : `${v}× ${ITEMS[k].name}`)).join(" · ");
    ms.append(el("div", "row", `${uniq}/${next.at} ${PACK.creatures} → "${next.title}"`), bar, el("div", "muted small", "Reward: " + rw));
  } else ms.append(el("div", null, "All milestones reached. Collection complete!"));
  const t = s.stats, kv = $("kv"); kv.textContent = "";
  const acc = t.throws ? Math.round((100 * t.excellent) / t.throws) : 0;
  for (const [k, v] of [[`${PACK.creatures[0].toUpperCase()}${PACK.creatures.slice(1)} spotted`, t.spawns], ["Encounters", t.engaged], ["Throws", t.throws], ["Excellent throws", `${t.excellent} (${acc}%)`], ["Fled", t.fled], ["Ran away", t.ran], ["Ignored", t.missed], [`${PACK.treatWord[0].toUpperCase()}${PACK.treatWord.slice(1)} used`, t.berries], ["Transferred", t.transferred], ["Best streak", t.bestStreak + " days"], ...(ROUTES.length ? [["Route stamps", `${Object.keys(s.stamps || {}).length}/${ROUTES.length}`]] : []), ...(SECRETS.length ? [["Secrets found", `${Object.keys(s.secrets || {}).length}/${SECRETS.length}`]] : []), ["Coins earned", t.coinsEarned.toLocaleString()], ["Coins spent", t.coinsSpent.toLocaleString()]]) {
    kv.append(el("dt", null, k), el("dd", null, String(v)));
  }
}
function renderRoutes() {
  const card = $("routeCard"), box = $("routes"); if (!card) return;
  card.hidden = !ROUTES.length; box.textContent = "";
  const on = st.route;
  // group by region (pack order), each a collapsible section; the one with the active route starts open
  const regions = [...new Set([...(PACK.routeRegions || []), ...ROUTES.map((r) => r.region || "Routes")])].filter((g) => ROUTES.some((r) => (r.region || "Routes") === g));
  for (const g of regions) {
    const rs = ROUTES.filter((r) => (r.region || "Routes") === g);
    const sec = el("details", "region"); sec.dataset.region = g;
    sec.open = regions.length === 1 || (on ? rs.some((r) => r.id === on.id) : openRegions.has(g));
    sec.addEventListener("toggle", () => { sec.open ? openRegions.add(g) : openRegions.delete(g); });
    const stamped = rs.filter((r) => st.save.stamps?.[r.id]).length;
    sec.append(el("summary", null, `${g} · ${rs.length} routes · ${stamped}/${rs.length} stamped`));
    for (const r of rs) {
      const active = on && on.id === r.id;
      if (!routeUnlocked(st.save.stamps, r.id, st.save.starter?.route)) {
        const need = CHAIN_ROUTES.findIndex((x) => x.id === r.id) - routesUnlocked(st.save.stamps) + 1;
        const after = r.opensAfter && ROUTES.find((x) => x.id === r.opensAfter);
        const lrow = el("div", "route locked"), li = el("div", "info");
        li.append(el("div", "dname", `${r.name} `), el("div", "small muted", after ? `Locked. Stamp ${after.name} to open it.` : need === 1 ? "Locked. Stamp 1 more route to open it." : `Locked. Stamp ${need} more routes to open it.`));
        li.firstChild.append(el("span", "small muted", "LOCKED"));
        const lb = el("button", "btn sm", "Locked"); lb.disabled = true;
        lrow.append(li, lb); sec.append(lrow); continue;
      }
      const row = el("div", "route" + (active ? " on" : ""));
      const info = el("div", "info");
      const got = r.ids.filter((id) => st.save.dex[id]?.c > 0).length;
      info.append(el("div", "dname", `${r.name} `), el("div", "small muted", r.blurb));
      const st_ = st.save.stamps?.[r.id];
      info.firstChild.append(el("span", st_ ? "small stamp" : "small muted", st_ ? "★ STAMPED" : `${got}/${r.ids.length} signed`));
      if (active) info.append(el("div", "small", null, { "data-routetimer": "1" }));
      const btn = el("button", "btn sm" + (active ? " warn" : " ok"), active ? "End" : on ? "Switch" : "Start");
      btn.addEventListener("click", async () => { await send({ type: "route", id: active ? null : r.id }); refresh(); });
      row.append(info, btn); sec.append(row);
    }
    box.append(sec);
  }
  if (!on) box.append(el("div", "small muted", `Start a route for ${Math.round(ROUTE_MS / 60e3)} min of faster spawns from that area.`));
  tickRoute();
}
function tickRoute() {
  const t = document.querySelector("[data-routetimer]"); if (!t || !st.route) return;
  const left = st.route.left - (Date.now() - st.now);
  if (left <= 0) refresh(); else t.textContent = `On route · ${mmss(left)} left · spawns every 30–90s`;
}
// ---------- v1.2: onboarding (guide intro + first signing) and reputation ----------
function renderOnboard(s) {
  const box = $("onboard"), O = ONBOARDING;
  if (!O || !STARTERS.length || s.starter) { box.hidden = true; return; }
  box.hidden = false; box.textContent = "";
  const fresh = !s.introSeen && s.stats.caught === 0;
  const guide = el("div", "guide"), bubble = el("div", "bubble");
  guide.append(img(`items/${O.guideSprite}.png`, "guidepic", O.guideName), bubble);
  box.append(guide);
  if (fresh && obStep < O.steps.length) {
    bubble.append(el("div", "gname", O.guideName), el("p", null, O.steps[obStep]));
    const row = el("div", "devrow");
    const skip = el("button", "btn sm", "Skip");
    skip.addEventListener("click", () => { obStep = O.steps.length; renderOnboard(st.save); });
    const last = obStep === O.steps.length - 1;
    const next = el("button", "btn sm ok", last ? "Pick my first signing" : `Next (${obStep + 1}/${O.steps.length})`);
    next.addEventListener("click", () => { obStep++; renderOnboard(st.save); });
    row.append(skip, next); bubble.append(row);
    return;
  }
  bubble.append(el("div", "gname", fresh ? O.guideName : O.lateTitle), el("p", null, fresh ? O.pickTitle : O.lateNote));
  const picks = el("div", "starters");
  for (const x of STARTERS) {
    const b = el("button", "starter"); b.type = "button";
    b.append(img(`sprites/${s.settings.art}/${x.pid}.png`, "spic", NAMES[x.pid]), el("div", "sname", NAMES[x.pid]), el("div", "small muted", O.pickNote(x.school)));
    b.addEventListener("click", async () => {
      for (const q of picks.children) q.disabled = true;
      const r = await send({ type: "pickStarter", pid: x.pid });
      if (r?.error) { bubble.append(el("p", "small bad-text", r.error)); for (const q of picks.children) q.disabled = false; return; }
      justPicked = true; showTab("trainer");
      await refresh();
    });
    picks.append(b);
  }
  box.append(picks);
}
// After the pick: if site access is already on, say spawns are live (otherwise the "Turn on spawns" card shows).
function renderReady() {
  const box = $("ready");
  box.hidden = !(justPicked && st.sites);
  if (box.hidden) return;
  box.textContent = "";
  const ok = el("button", "btn big", "Let's go");
  ok.addEventListener("click", () => { justPicked = false; render(); });
  box.append(el("h2", null, "You're in."), el("p", null, `Spawns are on. Browse normally: your first ${PACK.creature} shows up within a minute.`), ok);
}
// v1.3: a practice signing on the welcome page, before Chrome asks for any site access.
function renderPractice(s, gated) {
  const box = $("practice"), O = ONBOARDING;
  const show = !!O && welcome && !gated && !!s.starter && s.stats.caught === 0 && !practiceSkipped && !st.enc?.practice;
  box.hidden = !show;
  if (!show) return !!(welcome && st.enc?.practice && s.stats.caught === 0); // mid-practice: keep the site question for after
  box.textContent = "";
  const guide = el("div", "guide"), bubble = el("div", "bubble");
  guide.append(img(`items/${O.guideSprite}.png`, "guidepic", O.guideName), bubble);
  bubble.append(el("div", "gname", O.guideName), el("p", null, O.practiceText || "Let's try one right here. When they show up, click them, then hit Space when the line is in the GOLD middle."));
  const row = el("div", "devrow");
  const go = el("button", "btn sm ok", "Spawn a practice signing"), skip = el("button", "btn sm", "Skip");
  go.addEventListener("click", async () => {
    go.disabled = true;
    try {
      if (!globalThis.__pkbGame) await new Promise((res, rej) => { const sc = document.createElement("script"); sc.src = "game.js"; sc.onload = res; sc.onerror = rej; document.head.append(sc); });
      const r = await send({ type: "practice" });
      if (r?.error) { bubble.append(el("p", "small bad-text", r.error)); go.disabled = false; return; }
      box.hidden = true;
      globalThis.__pkbGame.spawn(r);
    } catch { bubble.append(el("p", "small bad-text", "Couldn't start the practice round.")); go.disabled = false; }
  });
  skip.addEventListener("click", () => { practiceSkipped = true; render(); });
  row.append(go, skip); bubble.append(row); box.append(guide);
  return true;
}
// v1.3: "just a few sites" (pack list) vs "everywhere"
function renderPerm() {
  const has = SITE_PACK.length > 0;
  $("grantPack").hidden = $("packList").hidden = !has;
  if (has) $("packList").textContent = "Starts with " + SITE_PACK.join(", ") + ".";
}
function renderSites(s) {
  const now = $("sitesNow"), ul = $("siteList"), acts = $("siteActs");
  now.textContent = ""; ul.textContent = ""; acts.textContent = "";
  if (!st.sites) now.textContent = "Nowhere yet. Pick sites on the Scout tab, or open a site and hit \"Play on this site\".";
  else if (st.allSites) now.textContent = "Everywhere (every normal website).";
  else {
    now.textContent = `On ${st.siteHosts.length} site${st.siteHosts.length === 1 ? "" : "s"}:`;
    for (const h of st.siteHosts) {
      const li = el("li", null, h + " "), x = el("button", "btn sm", "Remove");
      x.addEventListener("click", async () => { await chrome.permissions.remove({ origins: sitePatterns(h) }); refresh(); });
      li.append(x); ul.append(li);
    }
  }
  const add = (label, origins, cls = "btn sm ok") => { const b = el("button", cls, label); b.addEventListener("click", async () => { await chrome.permissions.request({ origins }); refresh(); }); acts.append(b); };
  if (!st.allSites && currentHost && /\./.test(currentHost) && !st.siteHosts.includes(currentHost)) add(`Add ${currentHost}`, sitePatterns(currentHost));
  if (!st.allSites && SITE_PACK.some((h) => !st.siteHosts.includes(h))) add("Add the starter sites", SITE_PACK.flatMap(sitePatterns), "btn sm");
  if (!st.allSites) add("Play everywhere", ORIGINS, "btn sm");
}
function renderRep(s) {
  const box = $("repLine"), R = PACK.reputation; if (!box) return;
  box.hidden = !R; if (!R) return;
  const rep = s.rep ?? R.start ?? 50, P = PACK.pitchRules || {};
  box.textContent = "";
  const bar = el("div", "xpbar wide"); const f = el("i"); f.style.width = rep + "%"; bar.append(f);
  const note = !P.investors?.length ? "" : rep < (P.coldHalfAt ?? 0) ? `VCs read your Cold Emails at ${P.coldHalfAt}.`
    : rep < (P.coldFullAt ?? 0) ? `Cold Emails reach VCs at half strength. Full at ${P.coldFullAt}.` : "VCs take your Cold Emails.";
  box.append(el("div", "row", null), bar, el("div", "small muted", `Excellents build rep; misses and walk-outs cost it. ${note}`));
  box.firstChild.append(el("span", null, `${PACK.text.repLabel || "Reputation"} `), el("b", null, `${rep}/100`));
}
function renderTasks() {
  const box = $("tasks"); box.textContent = "";
  const gifts = (rw) => Object.entries(rw).map(([k, v]) => (k === "coins" ? `${v}¢` : `${v}× ${ITEMS[k].name}`)).join(" + ");
  for (const t of st.tasks || []) {
    const row = el("div", "task" + (t.done ? " done" : ""));
    const top = el("div", "row");
    top.append(el("span", "tl", (t.done ? "✓ " : "") + t.label), el("span", "tr small", gifts(t.reward)));
    const bar = el("div", "xpbar wide"); const f = el("i"); f.style.width = (100 * t.progress) / t.target + "%"; bar.append(f);
    row.append(top, bar, el("div", "small muted", `${t.progress}/${t.target}`));
    box.append(row);
  }
  if (!(st.tasks || []).length) box.append(el("div", "muted", "New tasks every day."));
}
function renderBuddy(s) {
  const row = $("buddyRow"); row.textContent = "";
  const b = s.buddy;
  if (!b?.pid) {
    row.append(el("div", "muted", Object.keys(s.dex).length ? `Pick a buddy: open the ${PACK.dex}, tap one you've caught, then "Set as buddy".` : `Catch a ${PACK.creature}, then pick it as your buddy in the ${PACK.dex}. It hangs out in the corner of your pages and earns coins while you browse.`));
    return;
  }
  const pic = img(`sprites/${s.settings.art}/${b.pid}.png`, "buddypic" + (b.shiny ? " shiny" : ""), NAMES[b.pid]);
  const info = el("div", "info");
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const dayCoins = b.day === todayKey ? b.dayCoins : 0;
  info.append(el("div", "dname", NAMES[b.pid]));
  const bar = el("div", "xpbar wide"); const f = el("i"); f.style.width = (100 * b.mins) / BUDDY.rewardEveryMin + "%"; bar.append(f);
  info.append(el("div", "small muted", `${b.mins}/${BUDDY.rewardEveryMin} active min → +${BUDDY.coins}¢ +${BUDDY.xp} XP`), bar,
    el("div", "small muted", `Today ${dayCoins}/${BUDDY.dailyCoinCap}¢ · all-time ${b.earned}¢`));
  const btns = el("div", "devrow");
  const toggle = el("button", "btn sm" + (b.hidden ? " ok" : ""), b.hidden ? "Show on pages" : "Hide");
  toggle.addEventListener("click", async () => { await send({ type: "buddyHide", hidden: !b.hidden }); refresh(); });
  const reset = el("button", "btn sm", "Reset position");
  reset.addEventListener("click", async () => { await send({ type: "buddyPos", reset: true }); refresh(); });
  btns.append(toggle, reset);
  info.append(btns);
  row.append(pic, info);
}
function renderBuffs() {
  const s = st.save, b = $("buffs"); if (!b) return;
  b.textContent = "";
  const n = Date.now(), drift = n - st.now;
  for (const k of ["lure", "boost"]) {
    const left = st.buffs[k] - drift;
    if (left > 0) { const d = el("div", "buff"); d.append(itemImg(k), el("span", null, `${ITEMS[k].name} · ${mmss(left)}`)); b.append(d); }
  }
  const nx = $("next");
  if (!st.sites) nx.textContent = "Spawns are off until you turn them on above.";
  else if (s.snoozeUntil > n) nx.textContent = `Snoozed for ${fmtWait(s.snoozeUntil - n)}.`;
  else if (st.enc) nx.textContent = `A wild ${PACK.creature} is out there right now!`;
  else nx.textContent = `Next wild ${PACK.creature}: ${fmtWait(s.nextSpawnAt - n)}`;
}

function renderDex(s) {
  for (const b of $("dexFilter").children) b.classList.toggle("on", b.dataset.f === dexFilter);
  const dupes = Object.values(s.dex).reduce((a, d) => a + Math.max(0, d.c - Math.max(1, d.s)), 0);
  $("transferAll").textContent = dupes ? `Transfer ${dupes} dupes (+${dupes * TRANSFER_COINS}¢)` : "No dupes";
  $("transferAll").disabled = !dupes;
  const g = $("dexgrid"); g.textContent = "";
  // grouped by rarity, lowest tier first, each tier with a header and its caught count
  for (const t of TIER_ORDER) {
    const ids = [...TIERS[t].ids].sort((a, b) => a - b);
    const shown = ids.filter((id) => { const got = s.dex[id]?.c > 0; return !(dexFilter === "caught" && !got) && !(dexFilter === "missing" && got); });
    if (!shown.length) continue;
    const hd = el("div", "tierhead");
    const tb = el("span", "badge", TIERS[t].label); tb.style.background = TIERS[t].color;
    hd.append(tb, el("span", "small muted", `${ids.filter((id) => s.dex[id]?.c > 0).length}/${ids.length}`));
    g.append(hd);
  for (const id of shown) {
    const d = s.dex[id], got = d && d.c > 0;
    const tile = el("button", "tile" + (got ? " got" : "") + (selected === id ? " sel" : ""), null, { title: got ? NAMES[id] : `#${pad3(id)} ???` });
    tile.append(img(`sprites/${s.settings.art}/${id}.png`, "mon"), el("span", "num", "#" + pad3(id)));
    if (got && d.c > 1) tile.append(el("span", "cnt", "×" + d.c));
    if (got && d.s) tile.append(el("span", "star", "★"));
    tile.addEventListener("click", () => { selected = selected === id ? null : id; renderDex(st.save); });
    g.append(tile);
  }
  }
  const det = $("detail");
  det.hidden = !selected;
  if (!selected) return;
  det.textContent = "";
  const d = s.dex[selected], got = d && d.c > 0, tier = TIERS[TIER_OF[selected]];
  const big = img(`sprites/${s.settings.art}/${selected}.png`, "bigmon" + (got ? "" : " sil"));
  const info = el("div", "info");
  info.append(el("div", "dname", got ? `#${pad3(selected)} ${NAMES[selected]}` : `#${pad3(selected)} ???`));
  const badge = el("span", "badge", tier.label); badge.style.background = tier.color; info.append(badge);
  if (got) {
    info.append(el("div", "small", `Caught ×${d.c}${d.s ? ` · ★ shiny ×${d.s}` : ""}`), el("div", "small muted", "First caught " + new Date(d.f).toLocaleDateString()));
    if (s.buddy?.pid !== selected) {
      const bb = el("button", "btn sm ok", "Set as buddy");
      bb.addEventListener("click", async () => { await send({ type: "setBuddy", pid: selected }); await refresh(); });
      info.append(bb);
    } else info.append(el("div", "small", "★ Your buddy"));
    const extra = d.c - Math.max(1, d.s);
    if (extra > 0) {
      const tb = el("button", "btn sm", `Transfer ${extra} (+${extra * TRANSFER_COINS}¢)`);
      tb.addEventListener("click", async () => { await send({ type: "transfer", pid: selected }); refresh(); });
      info.append(tb);
    }
  } else info.append(el("div", "small muted", "Not caught yet."));
  det.append(big, info);
}
$("dexFilter").addEventListener("click", (e) => { if (e.target.dataset.f) { dexFilter = e.target.dataset.f; renderDex(st.save); } });
$("transferAll").addEventListener("click", async () => { const r = await send({ type: "transfer" }); await refresh(); if (r.transferred) $("transferAll").textContent = `Transferred ${r.transferred} → +${r.coins}¢`; });

function renderStore(s) {
  const list = $("storeList"); list.textContent = "";
  for (const it of STORE) {
    const item = ITEMS[it.item], locked = s.level < it.level;
    const row = el("div", "item" + (locked ? " locked" : ""));
    const left = el("div", "meta");
    left.append(el("div", "iname", item.name + (it.qty > 1 ? ` ×${it.qty}` : "")), el("div", "idesc", item.desc + (it.weekly ? ` Max ${it.weekly} per week (${it.weekly - st.masterThisWeek} left).` : "")));
    const btn = el("button", "btn buy");
    btn.append(img("items/coin.png", "coin"), el("span", null, it.price.toLocaleString()));
    if (locked) { btn.disabled = true; btn.textContent = `Lv ${it.level}`; }
    else if (s.coins < it.price || (it.weekly && st.masterThisWeek >= it.weekly)) btn.disabled = true;
    btn.addEventListener("click", async () => {
      const r = await send({ type: "buy", id: it.id });
      flash("storeToast", r.error ? r.error : `Bought ${r.got}× ${ITEMS[r.item].name}!`, !r.error);
      refresh();
    });
    row.append(itemImg(it.item, "ico big"), left, btn);
    list.append(row);
  }
}

function renderBag(s) {
  const list = $("bagList"); list.textContent = "";
  const n = Date.now(), drift = n - st.now;
  for (const k of ITEM_ORDER) {
    const c = s.inv[k] || 0;
    if (!c && !["b1", "lure", "boost"].includes(k) && !(st.buffs[k] > 0)) continue;
    const item = ITEMS[k], row = el("div", "item");
    const meta = el("div", "meta"); meta.append(el("div", "iname", `${item.name} ×${c}`), el("div", "idesc", item.desc));
    row.append(itemImg(k, "ico big"), meta);
    if (item.kind === "buff") {
      const left = st.buffs[k] - drift;
      const b = el("button", "btn use");
      if (left > 0) { b.disabled = true; b.textContent = mmss(left); b.dataset.timer = k; }
      else { b.textContent = "Use"; b.disabled = !c; }
      b.addEventListener("click", async () => { const r = await send({ type: "use", item: k }); flash("bagToast", r.error || `${item.name} activated for 30 min!`, !r.error); refresh(); });
      row.append(b);
    }
    list.append(row);
  }
}

function renderSettings(s) {
  renderSites(s);
  $("sound").checked = !s.settings.muted;
  $("pace").value = s.settings.pace;
  $("art").value = s.settings.art;
  const n = Date.now();
  $("snoozeState").textContent = s.snoozeUntil > n ? `Snoozed until ${new Date(s.snoozeUntil).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}.` : "Spawns are on.";
  $("resume").hidden = !(s.snoozeUntil > n);
  const ts = $("thisSite"); ts.textContent = "";
  if (currentHost) {
    const on = s.settings.blocked.some((h) => currentHost === h || currentHost.endsWith("." + h));
    const b = el("button", "btn sm" + (on ? " ok" : " warn"), on ? `Unblock ${currentHost}` : `Block ${currentHost}`);
    b.addEventListener("click", async () => { await send({ type: "block", host: currentHost, on: !on }); refresh(); });
    ts.append(b);
  }
  const ul = $("blocked"); ul.textContent = "";
  for (const h of s.settings.blocked) {
    const li = el("li", null, h), x = el("button", "x", "✕", { title: "Unblock" });
    x.addEventListener("click", async () => { await send({ type: "block", host: h, on: false }); refresh(); });
    li.append(x); ul.append(li);
  }
}

let toastT = 0;
function flash(id, text, good) {
  const t = $(id); if (!t) return;
  t.textContent = text; t.hidden = !text; t.className = "toast " + (good ? "good" : "bad");
  clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2200);
}

// ---------- events ----------
async function grantSites(origins) {
  const ok = await chrome.permissions.request({ origins });
  if (ok && welcome) {
    $("perm").textContent = "";
    $("perm").append(el("p", null, `You're all set! Browse normally: your first wild ${PACK.creature} shows up within a minute. Want them somewhere else too? Open ${PACK.gameName} on that site and hit "Play on this site". You can close this tab.`));
    $("perm").hidden = false;
    $("perm").classList.add("done");
    return;
  }
  refresh();
}
$("grant").addEventListener("click", () => grantSites(ORIGINS));
$("grantPack").addEventListener("click", () => grantSites(SITE_PACK.flatMap(sitePatterns)));
$("sound").addEventListener("change", (e) => send({ type: "setting", key: "muted", value: !e.target.checked }));
if (__DEV__) for (const k of TIER_ORDER) $("tier").append(el("option", null, TIERS[k].label, { value: k }));
for (const k of PACE_ORDER) $("pace").append(el("option", null, PACES[k].label, { value: k }));
$("pace").addEventListener("change", (e) => send({ type: "setting", key: "pace", value: e.target.value }).then(refresh));
$("exportBtn").addEventListener("click", async () => {
  const data = await send({ type: "exportSave" });
  const d = new Date(), stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const a = el("a", null, null, { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" })), download: `${PACK.gameName.replace(/[^\w-]+/g, "-")}-backup-${stamp}.json` });
  document.body.append(a); a.click(); a.remove();
  $("backupMsg").textContent = "Backup downloaded. Keep it somewhere safe.";
});
$("importBtn").addEventListener("click", () => $("importFile").click());
$("importFile").addEventListener("change", async (e) => {
  const f = e.target.files?.[0]; e.target.value = "";
  if (!f) return;
  if (f.size > 5e6) { $("backupMsg").textContent = "That file is too big to be a backup."; return; }
  let data; try { data = JSON.parse(await f.text()); } catch { $("backupMsg").textContent = "That file isn't valid JSON."; return; }
  if (!confirm("Restore this backup? It replaces your current progress.")) return;
  const r = await send({ type: "importSave", data });
  $("backupMsg").textContent = r.error ? r.error : `Restored! ${r.dex} ${PACK.creatures}, ${r.coins} coins.`;
  refresh();
});
for (const [k, label] of Object.entries(SPRITE_SETS)) $("art").append(el("option", null, label, { value: k }));
if (Object.keys(SPRITE_SETS).length < 2) $("art").closest("label").hidden = true;
$("art").addEventListener("change", (e) => send({ type: "setting", key: "art", value: e.target.value }).then(refresh));
document.querySelectorAll("[data-snooze]").forEach((b) => b.addEventListener("click", async () => {
  const v = b.dataset.snooze;
  await send({ type: "snooze", minutes: v === "tomorrow" ? 1 : +v, until: v === "tomorrow" ? "tomorrow" : undefined });
  refresh();
}));
$("spawnNow").addEventListener("click", async () => {
  const r = await send({ type: "spawnHere", tier: $("tier").value || null });
  if (r.ok) { if (!welcome) window.close(); return; }
  $("spawnMsg").textContent = "Couldn't spawn: " + (STATUS_TEXT[r.error]?.(r.diag || {}) || r.error);
  $("spawnMsg").className = "small bad-text";
});
document.querySelectorAll("[data-op]").forEach((b) => b.addEventListener("click", async () => {
  if (b.dataset.op === "reset" && !confirm("Wipe all progress?")) return;
  await send({ type: "debug", op: b.dataset.op });
  refresh();
}));
chrome.storage.onChanged.addListener((c, area) => { if (area === "local") refresh(); });
setInterval(() => {
  if (!st) return;
  if (tab === "trainer") { renderBuffs(); tickRoute(); }
  if (tab === "bag") for (const b of document.querySelectorAll("[data-timer]")) { const left = st.buffs[b.dataset.timer] - (Date.now() - st.now); if (left <= 0) refresh(); else b.textContent = mmss(left); }
}, 1000);

// Current site (for the Block button). Host permission lets us read the active tab's URL.
chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([t]) => {
  try { const u = new URL(t?.url || ""); if (/^https?:$/.test(u.protocol)) currentHost = u.hostname.replace(/^www\./, ""); } catch {}
  render();
}).catch(() => {});
if (PACK.disclaimer) { $("disclaimer").textContent = PACK.disclaimer; $("aboutCard").hidden = false; }
showTab(tab);
refresh();
if (!welcome) checkStatus();

// Buddy: your chosen creature sits in a corner of every page while a buddy is chosen and shown.
// Only registered when you have a visible buddy. Idle cost: one 5-min interval, one ~18s timeout,
// a few passive input listeners. No infinite animations.
import { BUDDY } from "./buddy-const.js";

(() => {
  if (globalThis.__pkbBuddy || window.top !== window) return;
  if (chrome.extension?.inIncognitoContext) return;
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const M = 16; // margin from the viewport edge

  let host = null, root = null, wrap = null, btn = null, cv = null, xBtn = null;
  let cur = null, dead = false, tickT = 0, bobT = 0, hadInput = false, spriteKey = "";

  const send = (m) => {
    try { return chrome.runtime.sendMessage(m).catch(() => { if (!chrome.runtime?.id) destroy(); return null; }); }
    catch { destroy(); return Promise.resolve(null); }
  };
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const vis = () => document.visibilityState === "visible" && !document.prerendering;

  const CSS = `
*{box-sizing:border-box}
.bud{position:fixed;inset:auto;margin:0;padding:0;border:0;background:transparent;overflow:visible;width:auto;height:auto;pointer-events:none;
 font:700 11px/1.2 ui-monospace,Menlo,Consolas,monospace;color:#202028}
.bud:popover-open,.bud.nopop{display:block}
.bud.nopop{z-index:2147483646}
.b{all:unset;display:block;position:relative;cursor:grab;pointer-events:auto;touch-action:none;-webkit-tap-highlight-color:transparent}
.b:active{cursor:grabbing}
.b canvas{display:block;image-rendering:pixelated;filter:drop-shadow(0 2px 0 rgba(0,0,0,.2))}
.b.shiny canvas{filter:hue-rotate(160deg) saturate(1.5) drop-shadow(0 0 3px #fff6a0)}
.b:focus-visible{outline:2px solid #3a7be0;outline-offset:3px}
.sh{position:absolute;left:20%;right:20%;bottom:-3px;height:6px;border-radius:50%;background:radial-gradient(rgba(0,0,0,.28),transparent 70%)}
.x{all:unset;position:absolute;right:-8px;top:-8px;width:16px;height:16px;line-height:14px;text-align:center;border-radius:50%;background:#fff;border:2px solid #202028;font-size:10px;cursor:pointer;pointer-events:auto;opacity:0;transition:opacity .15s}
.bud:hover .x,.x:focus-visible{opacity:1}
.tip{position:absolute;bottom:100%;left:50%;transform:translateX(-50%);margin-bottom:6px;white-space:nowrap;background:#fff;border:2px solid #202028;padding:2px 6px;opacity:0;transition:opacity .15s;pointer-events:none;box-shadow:2px 2px 0 rgba(0,0,0,.2)}
.bud:hover .tip{opacity:1}
.fl{position:absolute;left:50%;top:-6px;white-space:nowrap;pointer-events:none;font-size:14px;color:#ffd23a;
 text-shadow:2px 0 #202028,-2px 0 #202028,0 2px #202028,0 -2px #202028}
.fl.h{color:#ff5f8a;font-size:16px}
.fl.e{color:#e03030;font-size:16px}
`;

  function mount() {
    if (!host) {
      host = document.createElement("pkb-buddy");
      host.style.cssText = "all:initial!important;position:fixed!important;top:0!important;left:0!important;width:0!important;height:0!important;z-index:2147483646!important;pointer-events:none!important;display:block!important";
      root = host.attachShadow({ mode: __SHADOW__ });
      try { const sh = new CSSStyleSheet(); sh.replaceSync(CSS); root.adoptedStyleSheets = [sh]; } catch { root.append(h("style", null, CSS)); }
      wrap = h("div", "bud"); wrap.popover = "manual";
      btn = h("button", "b"); btn.type = "button";
      cv = h("canvas");
      xBtn = h("button", "x", "×"); xBtn.type = "button"; xBtn.title = "Hide buddy (bring it back from the popup)";
      const tip = h("span", "tip");
      btn.append(h("i", "sh"), cv);
      wrap.append(tip, btn, xBtn);
      root.append(wrap);
      wireDrag();
      xBtn.addEventListener("click", (e) => { e.stopPropagation(); if (e.isTrusted) send({ type: "buddyHide", hidden: true }); });
    }
    if (!host.isConnected) {
      document.documentElement.append(host);
      try { wrap.showPopover(); } catch { wrap.classList.add("nopop"); }
    }
  }

  async function draw(b) {
    const key = b.pid + ":" + b.sprite.length + ":" + b.shiny;
    if (key === spriteKey) return;
    spriteKey = key;
    const bin = atob(b.sprite), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const bm = await createImageBitmap(new Blob([u], { type: "image/png" }));
    // ~64px tall on screen, in half-pixel steps so pixel art stays crisp.
    const scale = Math.min(2, Math.max(1, Math.round((64 / Math.max(bm.width, bm.height)) * 2) / 2));
    cv.width = bm.width; cv.height = bm.height;
    const x = cv.getContext("2d"); x.imageSmoothingEnabled = false; x.clearRect(0, 0, bm.width, bm.height); x.drawImage(bm, 0, 0);
    cv.style.width = bm.width * scale + "px"; cv.style.height = bm.height * scale + "px";
    btn.classList.toggle("shiny", !!b.shiny);
    btn.setAttribute("aria-label", `Your buddy ${b.name}. Drag to move.`);
    wrap.querySelector(".tip").textContent = `${b.name} · your buddy`;
  }

  function place() {
    if (!cur || !wrap) return;
    const w = btn.offsetWidth || 48, hh = btn.offsetHeight || 48;
    const vw = document.documentElement.clientWidth || innerWidth, vh = innerHeight;
    const p = cur.pos || { x: 1, y: 1 }; // default: bottom-right corner
    wrap.style.left = Math.round(M + p.x * Math.max(0, vw - w - 2 * M)) + "px";
    wrap.style.top = Math.round(M + p.y * Math.max(0, vh - hh - 2 * M)) + "px";
  }

  async function apply(b) {
    if (dead) return;
    cur = b;
    if (!b || !b.pid || b.hidden) { teardown(); return; }
    mount();
    await draw(b);
    place();
    startTimers();
  }

  // ---------- drag (pointer events; a tap without movement = pet) ----------
  function wireDrag() {
    let sx = 0, sy = 0, ox = 0, oy = 0, moved = false, down = false;
    btn.addEventListener("pointerdown", (e) => {
      if (!e.isTrusted || e.button !== 0) return;
      e.stopPropagation();
      down = true; moved = false; sx = e.clientX; sy = e.clientY;
      ox = parseFloat(wrap.style.left) || 0; oy = parseFloat(wrap.style.top) || 0;
      btn.setPointerCapture(e.pointerId);
    });
    btn.addEventListener("pointermove", (e) => {
      if (!down) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true;
      wrap.style.left = ox + dx + "px"; wrap.style.top = oy + dy + "px";
    });
    const end = (e) => {
      if (!down) return;
      down = false;
      e.stopPropagation();
      if (!moved) { pet(); return; }
      const w = btn.offsetWidth, hh = btn.offsetHeight;
      const vw = document.documentElement.clientWidth || innerWidth, vh = innerHeight;
      const x = (parseFloat(wrap.style.left) - M) / Math.max(1, vw - w - 2 * M);
      const y = (parseFloat(wrap.style.top) - M) / Math.max(1, vh - hh - 2 * M);
      cur = { ...cur, pos: { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) } };
      place();
      send({ type: "buddyPos", x: cur.pos.x, y: cur.pos.y });
    };
    btn.addEventListener("pointerup", end);
    btn.addEventListener("pointercancel", end);
    btn.addEventListener("click", (e) => e.stopPropagation());
    btn.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pet(); } });
  }

  // ---------- juice ----------
  function hop(height = 10, dur = 420) {
    if (RM || !cv) return;
    cv.animate([{ transform: "translateY(0) scale(1,1)" }, { transform: "translateY(2px) scale(1.12,.88)", offset: 0.15 }, { transform: `translateY(-${height}px) scale(.94,1.08)`, offset: 0.5 }, { transform: "translateY(0) scale(1.06,.94)", offset: 0.85 }, { transform: "translateY(0) scale(1,1)" }], { duration: dur, easing: "ease-out" });
  }
  function float(text, cls = "") {
    if (!wrap) return;
    const f = h("div", "fl " + cls, text);
    wrap.append(f);
    f.animate([{ transform: "translate(-50%,0)", opacity: 0 }, { transform: "translate(-50%,-10px)", opacity: 1, offset: 0.2 }, { transform: "translate(-50%,-34px)", opacity: 0 }], { duration: 1300, easing: "ease-out" })
      .finished.then(() => f.remove(), () => f.remove());
  }
  function pet() { hop(12); float("♥", "h"); }
  function react(kind) {
    if (!wrap || !cur) return;
    if (kind === "spawn") { float("!", "e"); hop(14, 380); setTimeout(() => hop(10, 360), 420); }
    if (kind === "caught") { float("♥", "h"); hop(16, 450); setTimeout(() => hop(10, 400), 500); }
  }

  // ---------- timers: occasional bob + 5-min activity ticks, only while visible ----------
  function startTimers() {
    stopTimers();
    if (!vis() || !cur) return;
    const bob = () => { if (!vis()) return; hop(6, 520); bobT = setTimeout(bob, 15000 + Math.random() * 5000); };
    bobT = setTimeout(bob, 4000 + Math.random() * 6000);
    tickT = setInterval(async () => {
      if (!vis() || !cur) return;
      if (host && !host.isConnected) mount(), place();
      const active = hadInput; hadInput = false;
      if (!active) return; // left open overnight earns nothing
      const r = await send({ type: "buddyTick" });
      if (r?.reward) { float(`+${r.reward.coins}¢`); hop(12); }
    }, BUDDY.tickMs);
  }
  function stopTimers() { clearTimeout(bobT); clearInterval(tickT); bobT = tickT = 0; }

  function teardown() {
    stopTimers();
    if (wrap) { try { for (const a of wrap.getAnimations({ subtree: true })) a.cancel(); } catch {} try { wrap.hidePopover(); } catch {} }
    host?.remove(); host = root = wrap = btn = cv = xBtn = null; spriteKey = "";
  }
  function destroy() { dead = true; teardown(); }

  const mark = () => { hadInput = true; };
  for (const ev of ["pointerdown", "keydown", "wheel"]) addEventListener(ev, mark, { capture: true, passive: true });
  addEventListener("scroll", mark, { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => (vis() && cur ? (mount(), place(), startTimers()) : stopTimers()));
  addEventListener("resize", () => place(), { passive: true });
  addEventListener("pagehide", stopTimers);
  addEventListener("pageshow", (e) => { if (e.persisted && cur) startTimers(); });
  try { chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.buddy) apply(c.buddy.newValue); }); } catch {}

  globalThis.__pkbBuddy = { react, destroy };
  try { chrome.storage.local.get("buddy").then(({ buddy }) => apply(buddy), destroy); } catch { destroy(); }
})();

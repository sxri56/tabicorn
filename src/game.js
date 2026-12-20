// Injected on demand (only when a spawn is claimed). Renders the wild creature and the catch overlay
// inside a closed shadow root, using top-layer popovers so page z-index / transforms can't hide it.
import { THROWS, BALLS, BALL_ORDER, BERRIES, BERRY_ORDER, ITEMS, PACK, pitchCheck } from "./data.js";
const T = PACK.text;
import { CSS } from "./game.css.js";

(() => {
  if (globalThis.__pkbGame) return;

  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const done = (a) => a.finished.catch(() => {});
  const rnd = (a, b) => a + Math.random() * (b - a);

  let host = null, root = null, dead = false;
  let spawnEl = null, spawnInfo = null, despawnTimer = 0;
  let ov = null, onKey = null, mo = null;

  const send = (m) => {
    try { return chrome.runtime.sendMessage(m).catch(() => { if (!chrome.runtime?.id) destroy(); return null; }); }
    catch { destroy(); return Promise.resolve(null); }
  };

  // ---------- DOM helpers ----------
  function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function mount() {
    if (host && host.isConnected) return;
    if (!host) {
      host = document.createElement("pkb-root");
      host.style.cssText = "all:initial!important;position:fixed!important;top:0!important;left:0!important;width:0!important;height:0!important;z-index:2147483647!important;pointer-events:none!important;display:block!important;contain:none!important";
      root = host.attachShadow({ mode: __SHADOW__ });
      try { const sh = new CSSStyleSheet(); sh.replaceSync(CSS); root.adoptedStyleSheets = [sh]; }
      catch { root.append(h("style", null, CSS)); }
    }
    document.documentElement.append(host); // re-mount if an SPA wiped it
    // While something is on screen, put it straight back if the page removes us (aggressive SPAs).
    // Only watches <html>'s direct children, so the cost is a no-op callback on rare top-level changes.
    if (!mo) {
      mo = new MutationObserver(() => {
        if (dead || host.isConnected || !(spawnEl || ov)) return;
        document.documentElement.append(host);
        for (const el of [spawnEl, ov]) if (el) { try { if (!el.matches(":popover-open")) el.showPopover(); } catch {} }
      });
      mo.observe(document.documentElement, { childList: true });
    }
  }
  function showTop(el) { root.append(el); try { el.showPopover(); } catch { el.classList.add("nopop"); } }
  // Cancel every Web Animation in the subtree first: WAAPI animations on removed nodes keep ticking.
  function hideTop(el) {
    try { for (const a of el.getAnimations({ subtree: true })) a.cancel(); } catch {}
    try { el.hidePopover(); } catch {}
    el.remove();
  }
  const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

  async function bitmap(b64) {
    const bin = atob(b64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return createImageBitmap(new Blob([u], { type: "image/png" }));
  }
  function canvasOf(bm, scale, cls) {
    const c = h("canvas", cls);
    c.width = bm.width; c.height = bm.height;
    const x = c.getContext("2d"); x.imageSmoothingEnabled = false; x.drawImage(bm, 0, 0);
    c.style.width = bm.width * scale + "px"; c.style.height = bm.height * scale + "px";
    return c;
  }
  function burst(parent, x, y, n, colors, dist = 60, cls = "px", life = 650) {
    if (RM) n = Math.min(n, 4);
    for (let i = 0; i < n; i++) {
      const p = h("i", cls);
      p.style.left = x + "px"; p.style.top = y + "px";
      p.style.background = colors[i % colors.length];
      parent.append(p);
      const a = (i / n) * Math.PI * 2 + rnd(-0.3, 0.3), d = dist * rnd(0.6, 1.1);
      const dx = Math.cos(a) * d, dy = Math.sin(a) * d;
      p.animate([{ transform: "translate(0,0) scale(1)", opacity: 1 }, { transform: `translate(${dx}px,${dy + 20}px) scale(.3)`, opacity: 0 }],
        { duration: life * rnd(0.8, 1.2), easing: "cubic-bezier(.2,.8,.4,1)" }).finished.then(() => p.remove(), () => p.remove());
    }
  }
  function floatText(parent, x, y, text, cls = "float") {
    const f = h("div", cls, text);
    f.style.left = x + "px"; f.style.top = y + "px";
    parent.append(f);
    f.animate([{ transform: "translate(-50%,0)", opacity: 0 }, { transform: "translate(-50%,-14px)", opacity: 1, offset: 0.2 }, { transform: "translate(-50%,-46px)", opacity: 0 }],
      { duration: 1400, easing: "ease-out" }).finished.then(() => f.remove(), () => f.remove());
  }

  // ---------- chiptune SFX (synthesized, no audio files) ----------
  let ac = null, muted = false;
  function audio() {
    if (muted) return null;
    try { if (!ac) ac = new AudioContext(); if (ac.state === "suspended") ac.resume(); } catch { ac = null; }
    return ac;
  }
  function tone(f, dur, { type = "square", vol = 0.06, when = 0, to = 0 } = {}) {
    const a = audio(); if (!a) return;
    const t0 = a.currentTime + when, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(a.destination); o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function noise(dur, { vol = 0.08, when = 0, from = 4000, to = 400 } = {}) {
    const a = audio(); if (!a) return;
    const t0 = a.currentTime + when, len = Math.ceil(a.sampleRate * dur);
    const buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain();
    s.buffer = buf; fl.type = "bandpass"; fl.frequency.setValueAtTime(from, t0); fl.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(fl).connect(g).connect(a.destination); s.start(t0); s.stop(t0 + dur);
  }
  const notes = (seq, step, opts) => seq.forEach((f, i) => f && tone(f, step * 0.95, { ...opts, when: i * step }));
  const SFX = {
    appear: () => notes([659, 880, 1319], 0.07, { vol: 0.04 }),
    open: () => { notes([392, 523, 659, 784], 0.06, { vol: 0.05 }); noise(0.25, { vol: 0.03, from: 2000, to: 6000 }); },
    throw: () => { noise(0.35, { vol: 0.06, from: 800, to: 5000 }); tone(300, 0.3, { to: 900, vol: 0.03 }); },
    miss: () => { noise(0.3, { vol: 0.05, from: 3000, to: 300 }); tone(500, 0.25, { to: 160, vol: 0.03, type: "triangle" }); },
    hit: () => { tone(160, 0.12, { type: "triangle", vol: 0.12, to: 60 }); noise(0.08, { vol: 0.08, from: 1500, to: 300 }); },
    absorb: () => tone(200, 0.35, { to: 1600, vol: 0.04, type: "sawtooth" }),
    shake: () => { tone(220, 0.05, { vol: 0.07 }); tone(180, 0.06, { vol: 0.06, when: 0.09 }); },
    click: () => { tone(1200, 0.04, { vol: 0.07 }); tone(1800, 0.05, { vol: 0.05, when: 0.05 }); },
    caught: () => notes([523, 659, 784, 1047, 0, 784, 1047, 1319], 0.09, { vol: 0.05 }),
    coin: () => { tone(988, 0.08, { vol: 0.05 }); tone(1319, 0.2, { vol: 0.05, when: 0.08 }); },
    break: () => { noise(0.15, { vol: 0.1, from: 3000, to: 800 }); tone(700, 0.2, { to: 250, vol: 0.05 }); },
    flee: () => notes([784, 659, 523, 392, 262], 0.07, { vol: 0.04, type: "triangle" }),
    levelup: () => notes([523, 659, 784, 1047, 1319, 1568], 0.07, { vol: 0.05 }),
    tick: () => tone(1500, 0.03, { vol: 0.03 }),
  };
  const sfx = (k) => { try { SFX[k]?.(); } catch {} };

  // ---------- wild spawn on the page ----------
  async function spawn(r) {
    if (dead || spawnEl || ov) return;
    spawnInfo = r; muted = !!r.settings?.muted;
    const bm = await bitmap(r.sprite);
    mount();
    await frame(); // split setup across frames: stylesheet/shadow first, then content
    const S = PACK.spawnScale ?? 2, w = bm.width * S, hgt = bm.height * S;
    const vv = globalThis.visualViewport, vw = vv ? vv.width : innerWidth, vh = vv ? vv.height : innerHeight;
    const x = Math.round(rnd(24, Math.max(25, vw - w - 24)));
    const y = Math.round(rnd(vh * 0.3, Math.max(vh * 0.3 + 1, vh - hgt - 28)));

    const wrap = h("div", "spawn"); wrap.popover = "manual";
    wrap.style.left = x + "px"; wrap.style.top = y + "px";
    const btn = h("button", "mon-btn"); btn.type = "button";
    btn.setAttribute("aria-label", T.spawnAria(r.name));
    const shadow = h("i", "shadow");
    const c = canvasOf(bm, S, "mon" + (r.enc.shiny ? " shiny" : ""));
    const bubble = h("b", "bubble", r.enc.shiny ? "★" : "!");
    btn.append(shadow, c);
    wrap.append(bubble, btn);
    showTop(wrap);
    spawnEl = wrap;

    btn.animate([{ transform: "translateY(24px) scale(.2)", opacity: 0 }, { transform: "translateY(-10px) scale(1.15)", opacity: 1, offset: 0.6 }, { transform: "none", opacity: 1 }],
      { duration: RM ? 1 : 480, easing: "cubic-bezier(.2,.9,.3,1.2)" });
    burst(wrap, w / 2, hgt, 10, ["#58b048", "#78c860", "#3e8a34"], 46);
    bubble.animate([{ transform: "translate(-50%,8px) scale(0)", opacity: 0 }, { transform: "translate(-50%,0) scale(1.2)", opacity: 1, offset: 0.25 }, { transform: "translate(-50%,0) scale(1)", opacity: 1, offset: 0.8 }, { transform: "translate(-50%,-6px) scale(1)", opacity: 0 }],
      { duration: 1800, fill: "forwards" });
    if (!RM) c.animate([{ transform: "translateY(0)" }, { transform: "translateY(-5px)" }, { transform: "translateY(0)" }],
      { duration: 1500, iterations: Math.ceil(ECON_DESPAWN / 1500), easing: "ease-in-out", delay: 500 });
    if (r.enc.shiny) sparkleLoop(wrap, w, hgt);
    // AudioContext creation costs ~40ms: never on the spawn frame. Defer the chime to idle time.
    if (!muted && navigator.userActivation?.hasBeenActive) (globalThis.requestIdleCallback || setTimeout)(() => sfx("appear"), { timeout: 900 });

    btn.addEventListener("click", (ev) => { ev.stopPropagation(); if (ev.isTrusted) openCatch(bm); });
    try { globalThis.__pkbBuddy?.react("spawn"); } catch {}
    despawnTimer = setTimeout(despawn, Math.max(1000, r.enc.expiresAt - Date.now()));
  }
  const ECON_DESPAWN = 45000;
  function sparkleLoop(parent, w, hgt) {
    let n = 0;
    const tick = () => { if (!parent.isConnected || n++ > 30) return; burst(parent, rnd(0, w), rnd(0, hgt), 3, ["#fff6a0", "#ffffff"], 18, "spark", 500); setTimeout(tick, 1400); };
    tick();
  }
  async function despawn() {
    const el = spawnEl; if (!el) return;
    spawnEl = null;
    const btn = el.querySelector(".mon-btn");
    burst(el, btn.offsetWidth / 2, btn.offsetHeight / 2, 8, ["#e8e8e8", "#bdbdbd"], 34);
    await done(btn.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.6) translateY(10px)" }], { duration: 400, fill: "forwards" }));
    hideTop(el);
    send({ type: "despawn", encId: spawnInfo?.enc.id });
    spawnInfo = null;
  }

  // ---------- catch overlay ----------
  async function openCatch(bm) {
    if (ov || !spawnEl) return;
    clearTimeout(despawnTimer);
    const info = spawnInfo, enc = info.enc;
    audio(); sfx("open");
    const r = await send({ type: "engage", encId: enc.id });
    if (!r || r.gone || r.error) { despawn(); return; }
    hideTop(spawnEl); spawnEl = null;

    const ballBm = {}, berryBm = {};
    for (const b of BALL_ORDER) ballBm[b] = await bitmap(r.sprites[b]);
    for (const b of BERRY_ORDER) berryBm[b] = await bitmap(r.sprites[b]);
    const eggBm = await bitmap(r.sprites.boost);
    let berrySel = null;

    let inv = r.inv, state = "aim", misses = r.misses || 0;
    // v1.2: reputation + pitch rules decide which pitches reach this character; S+ get a harder bar
    let rep = r.rep ?? 50, fails = 0;
    const hard = r.hard || null;
    let zc = 0.5, zk = 1; // gold-zone centre and scale (hard bar only)
    const canPitch = (b) => pitchCheck(enc.pid, enc.tier, rep, b).ok;
    let sel = BALL_ORDER.find((b) => inv[b] > 0 && canPitch(b)) || BALL_ORDER.find((b) => inv[b] > 0) || "b1";
    const speedBase = info.t.speed;

    // --- build DOM ---
    ov = h("div", "ov"); ov.popover = "manual";
    ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", T.catchAria(info.name));
    const panel = h("div", "panel");
    const top = h("div", "top");
    const badge = h("span", "badge", (enc.shiny ? T.shiny + " " : "") + info.t.label.toUpperCase());
    badge.style.background = info.t.color;
    const title = h("span", "title", T.encounterTitle(info.name.toUpperCase()));
    const muteB = h("button", "ibtn", muted ? "🔇" : "🔊"); muteB.type = "button"; muteB.title = "Sound (M)";
    const runB = h("button", "ibtn run", "RUN"); runB.type = "button"; runB.title = "Run away (Esc)";
    top.append(badge, title);
    if (r.boost > 0) {
      const chip = h("span", "chip"); chip.title = `${ITEMS.boost.name} active: ${Math.ceil(r.boost / 60000)} min left`;
      chip.append(canvasOf(eggBm, 1, "bicon"), h("b", null, "2×"));
      top.append(chip);
    }
    top.append(muteB, runB);

    const scene = h("div", "scene");
    const ground = h("i", "ground");
    const monWrap = h("div", "monwrap");
    const mon = canvasOf(bm, PACK.battleScale ?? 3, "bigmon" + (enc.shiny ? " shiny" : ""));
    monWrap.append(mon);
    const qual = h("div", "qual");
    const fx = h("div", "fx");
    scene.append(ground, monWrap, qual, fx);

    const msg = h("div", "msg"); const msgT = h("span", "msgt"); msg.append(msgT, h("i", "caret"));
    const bar = h("div", "bar"); const cursor = h("i", "cursor"); bar.append(cursor);
    const ballsRow = h("div", "balls");
    const ballBtns = {};
    BALL_ORDER.forEach((b, i) => {
      const bb = h("button", "ballbtn"); bb.type = "button"; bb.title = `${BALLS[b].name} (${i + 1})`;
      bb.append(canvasOf(ballBm[b], 2, "bicon"), h("span", "cnt"));
      bb.addEventListener("click", (e) => { e.stopPropagation(); if (e.isTrusted) choose(b); });
      ballBtns[b] = bb; ballsRow.append(bb);
    });
    const berryBtns = {};
    const sep = h("i", "sep");
    ballsRow.append(sep);
    BERRY_ORDER.forEach((b, i) => {
      const bb = h("button", "ballbtn berry"); bb.type = "button"; bb.title = `${BERRIES[b].name}: ×${BERRIES[b].mult} on your next throw (${i + 5})`;
      bb.append(canvasOf(berryBm[b], 2, "bicon"), h("span", "cnt"));
      bb.addEventListener("click", (e) => { e.stopPropagation(); if (e.isTrusted) feed(b); });
      berryBtns[b] = bb; ballsRow.append(bb);
    });
    const hint = h("div", "hint", T.hint);
    const cont = h("button", "cont", "CONTINUE ▶"); cont.type = "button"; cont.hidden = true;
    panel.append(top, scene, msg, bar, ballsRow, hint, cont);
    ov.append(panel);
    showTop(ov);

    // --- helpers bound to this encounter ---
    let typing = 0;
    function say(text) {
      clearTimeout(typing);
      if (RM) { msgT.textContent = text; return Promise.resolve(); }
      msgT.textContent = "";
      return new Promise((res) => {
        let i = 0;
        const step = () => { msgT.textContent = text.slice(0, ++i); if (i < text.length) typing = setTimeout(step, 16); else res(); };
        step();
      });
    }
    function renderBalls() {
      for (const b of BALL_ORDER) {
        const bb = ballBtns[b], n = inv[b] || 0;
        bb.querySelector(".cnt").textContent = b === "master" ? (n ? "×" + n : "") : "×" + n;
        bb.hidden = n === 0 && b !== "b1";
        bb.classList.toggle("sel", b === sel);
        bb.disabled = n === 0;
        bb.classList.toggle("nogo", n > 0 && !canPitch(b));
      }
      let anyBerry = false;
      for (const b of BERRY_ORDER) {
        const bb = berryBtns[b], n = inv[b] || 0;
        bb.querySelector(".cnt").textContent = "×" + n;
        bb.hidden = n === 0 && berrySel !== b;
        bb.classList.toggle("sel", berrySel === b);
        anyBerry ||= !bb.hidden;
      }
      sep.hidden = !anyBerry;
    }
    function feed(b) {
      if (state !== "aim" || !(inv[b] > 0)) return;
      berrySel = berrySel === b ? null : b;
      renderBalls();
      if (!berrySel) { say(T.treatAway); return; }
      sfx("coin");
      const mr = mon.getBoundingClientRect(), sr = scene.getBoundingClientRect();
      floatText(fx, mr.left - sr.left + mr.width / 2, mr.top - sr.top + 10, "♥", "float heart");
      if (!RM) mon.animate([{ transform: "scale(1)" }, { transform: "scale(1.08,.92)" }, { transform: "scale(.95,1.06)" }, { transform: "scale(1)" }], { duration: 380 });
      say(T.treat(BERRIES[b].name, BERRIES[b].mult));
    }
    function choose(b) {
      if (!(inv[b] > 0) || state !== "aim") return;
      sel = b; renderBalls(); sfx("tick");
    }
    renderBalls();

    // --- timing bar (rAF only while aiming) ---
    let raf = 0, t0 = performance.now(), pos = 0, barW = 0, dir = 1, last = 0, fakeAt = 0;
    const speed = () => speedBase * (misses >= 2 ? 0.7 : 1);
    const drifting = () => !!(hard && hard.drift && fails > 0);
    // paint the bar's bands around the (possibly moved/shrunk) gold centre
    function paintBar() {
      const pc = (x) => Math.max(0, Math.min(100, x * 100)).toFixed(2) + "%";
      const bands = [["#cfcfba", 0.40], ["#6fa8e0", 0.24], ["#5cbf5c", 0.12], ["#f2c230", 0.04]];
      const stops = ["#d85a4a 0", `#d85a4a ${pc(zc - 0.40 * zk)}`];
      for (let i = 0; i < bands.length; i++) { const [c, w] = bands[i], nx = bands[i + 1]?.[1] ?? -w; stops.push(`${c} ${pc(zc - w * zk)}`, `${c} ${pc(zc - nx * zk)}`); }
      for (let i = bands.length - 2; i >= 0; i--) { const [c, w] = bands[i], inner = bands[i + 1][1]; stops.push(`${c} ${pc(zc + inner * zk)}`, `${c} ${pc(zc + w * zk)}`); }
      stops.push(`#d85a4a ${pc(zc + 0.40 * zk)}`, "#d85a4a 100%");
      bar.style.background = `linear-gradient(90deg,${stops.join(",")})`;
    }
    function loop(now) {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0; last = now;
      pos += dir * dt * speed();
      if (pos > 1) { pos = 2 - pos; dir = -1; } else if (pos < 0) { pos = -pos; dir = 1; }
      if (fakeAt && now >= fakeAt) { dir = -dir; fakeAt = 0; } // SSS fake-out: one surprise reversal per aim
      if (drifting()) { zc = 0.5 + hard.drift * Math.sin((now - t0) / 1000 * 1.3); paintBar(); }
      cursor.style.transform = `translateX(${pos * barW}px)`;
      raf = requestAnimationFrame(loop);
    }
    function startAim() {
      state = "aim"; panel.classList.remove("busy");
      barW = bar.clientWidth - 4;
      t0 = performance.now(); last = 0; pos = Math.random(); dir = Math.random() < 0.5 ? 1 : -1;
      fakeAt = hard?.fakeout && !RM ? t0 + rnd(400, 1100) : 0;
      if (hard) paintBar();
      cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
    }
    // after a failed attempt on a hard-bar character: the sweet spot shrinks (and starts drifting)
    function tighten() {
      if (!hard) return false;
      fails++; zk = Math.max(hard.minScale ?? 0.4, Math.pow(hard.shrink ?? 0.8, fails));
      return fails === 1;
    }
    async function sayBlocked(pc) {
      sfx("miss");
      const need = pc.need, nm = info.name;
      const text = pc.why === "cold"
        ? (T.coldIgnored || ((n, rp, at) => `${n} ignores Cold Emails until your rep is ${at} (now ${rp}).`))(nm, rep, PACK.pitchRules?.coldHalfAt ?? 0)
        : (T.needPitch || ((n, i) => `${n} only takes a ${i} or better.`))(nm, BALLS[need].name);
      const alt = BALL_ORDER.find((b) => BALL_ORDER.indexOf(b) >= BALL_ORDER.indexOf(need) && inv[b] > 0 && canPitch(b));
      if (alt) { sel = alt; renderBalls(); }
      await say(text);
    }
    function stopAim() { cancelAnimationFrame(raf); raf = 0; }

    // --- entrance ---
    panel.animate([{ transform: "scale(.85) translateY(20px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: RM ? 1 : 260, easing: "cubic-bezier(.2,.9,.3,1.2)" });
    mon.animate([{ transform: "scale(0)", filter: "brightness(5)" }, { transform: "scale(1.1)", filter: "brightness(2)", offset: 0.6 }, { transform: "scale(1)", filter: "brightness(1)" }], { duration: RM ? 1 : 500, delay: 120, fill: "backwards" });
    const bob = RM ? null : monWrap.animate([{ transform: "translateY(0)" }, { transform: "translateY(-6px)" }, { transform: "translateY(0)" }], { duration: 1400, iterations: 400, easing: "ease-in-out" });
    if (enc.shiny) burst(fx, scene.clientWidth / 2, 110, 14, ["#fff6a0", "#ffffff", "#ffd84a"], 90, "spark", 900);
    const intro = [r.line ? `${T.appeared(info.name.toUpperCase())} ${r.line}` : T.appeared(info.name.toUpperCase())];
    if (r.gift) intro.push(T.gift(r.gift, BALLS.b1.name));
    if (r.rescue) intro.push(T.rescue(r.rescue));
    const P = PACK.pitchRules;
    if (P?.minBall?.[enc.tier]) intro.push((T.needPitch || ((n, i) => `${n} only takes a ${i} or better.`))(info.name, BALLS[P.minBall[enc.tier]].name));
    else if ((P?.investors || []).includes(+enc.pid) && rep < (P.coldHalfAt ?? 0)) intro.push((T.coldIgnored || ((n, rp, at) => `${n} ignores Cold Emails until your rep is ${at} (now ${rp}).`))(info.name, rep, P.coldHalfAt));
    const TIP = "Tip: click (or press Space) when the line is in the GOLD middle. Gold = Excellent = best odds.";
    let acted = false, hintT = 0; // any pitch attempt cancels the delayed intro hint, so it can't overwrite a reply
    say(intro.join("  ")).then(() => {
      if (state !== "aim" || acted) return;
      if (r.tutorial) {
        hintT = setTimeout(() => state === "aim" && !acted && say(TIP), 700);
        if (!RM) bar.animate([{ boxShadow: "0 0 0 0 rgba(242,194,48,0)" }, { boxShadow: "0 0 0 5px rgba(242,194,48,.9)" }, { boxShadow: "0 0 0 0 rgba(242,194,48,0)" }], { duration: 900, iterations: 4, delay: 700 });
      } else hintT = setTimeout(() => state === "aim" && !acted && say(T.aim), 900);
    });
    const gifts = (rw) => Object.entries(rw).map(([k, v]) => (k === "coins" ? `+${v}¢` : `+${v} ${ITEMS[k].name}`)).join(" ");
    const taskLines = (list) => (list || []).map((t) => `TASK DONE! ${t.label}  ${gifts(t.reward)}`);
    startAim();

    // --- input ---
    const swallow = (e) => e.stopPropagation();
    for (const ev of ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "wheel", "contextmenu"]) ov.addEventListener(ev, swallow);
    ov.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!e.isTrusted) return;
      if (e.target === cont) return finish();
      if (e.target === runB) return runAway();
      if (e.target === muteB) return toggleMute();
      if (panel.contains(e.target) && state === "aim") throwBall();
    });
    onKey = (e) => {
      if (!e.isTrusted) return;
      const k = e.key;
      if (k === " " || k === "Enter") { state === "end" ? finish() : throwBall(); }
      else if (k === "Escape") { state === "end" ? finish() : runAway(); }
      else if (k >= "1" && k <= "4") choose(BALL_ORDER[+k - 1]);
      else if (k === "5") feed("t1");
      else if (k === "6") feed("t2");
      else if (k === "m" || k === "M") toggleMute();
      else return;
      e.preventDefault(); e.stopImmediatePropagation();
    };
    addEventListener("keydown", onKey, true);

    function toggleMute() {
      muted = !muted; muteB.textContent = muted ? "🔇" : "🔊";
      if (muted && ac) { ac.close(); ac = null; }
      send({ type: "setting", key: "muted", value: muted });
    }

    // --- throw sequence ---
    async function throwBall() {
      if (state !== "aim" || !(inv[sel] > 0)) return;
      acted = true; clearTimeout(hintT);
      const gate = pitchCheck(enc.pid, enc.tier, rep, sel);
      if (!gate.ok) { sayBlocked(gate); return; } // nothing spent; keep aiming
      state = "throw"; panel.classList.add("busy"); stopAim();
      const d = Math.abs(pos - zc) / zk;
      const q = (THROWS.find((t) => d <= t.max) || { q: "miss" }).q;
      const resP = send({ type: "throw", encId: enc.id, ball: sel, q, berry: berrySel });
      sfx("throw");
      say(T.go(BALLS[sel].name.toUpperCase()));
      // quality pop text
      qual.textContent = { excellent: "EXCELLENT!", great: "GREAT!", nice: "NICE!", okay: "", miss: "MISS!" }[q];
      qual.className = "qual q-" + q;
      if (qual.textContent) qual.animate([{ transform: "translate(-50%,-50%) scale(.3) rotate(-8deg)", opacity: 0 }, { transform: "translate(-50%,-50%) scale(1.25) rotate(3deg)", opacity: 1, offset: 0.3 }, { transform: "translate(-50%,-50%) scale(1)", opacity: 1, offset: 0.75 }, { transform: "translate(-50%,-60%) scale(1)", opacity: 0 }], { duration: 1100 });

      // geometry (one layout read)
      const sr = scene.getBoundingClientRect(), mr = mon.getBoundingClientRect();
      const tx = mr.left - sr.left + mr.width / 2, ty = mr.top - sr.top + mr.height / 2;
      const gy = mr.bottom - sr.top - 14;
      const sx = sr.width / 2, sy = sr.height + 40;
      const ball = canvasOf(ballBm[sel], 2, "tball");
      fx.append(ball);
      const BW = 36;
      const miss = q === "miss";
      const ex = miss ? tx + (Math.random() < 0.5 ? -1 : 1) * rnd(90, 130) : tx, ey = miss ? ty + 40 : ty;
      ball.style.left = ex - BW / 2 + "px"; ball.style.top = ey - BW / 2 + "px";
      const frames = [];
      for (let i = 0; i <= 14; i++) {
        const u = i / 14;
        const x = sx + (ex - sx) * u - ex, y = sy + (ey - sy) * u - 140 * 4 * u * (1 - u) - ey;
        frames.push({ transform: `translate(${x}px,${y}px) rotate(${u * 720}deg) scale(${1.25 - 0.3 * u})` });
      }
      await done(ball.animate(frames, { duration: RM ? 200 : 620, easing: "linear", fill: "forwards" }));

      const res = await resP;
      if (!res || res.gone || res.error) { ball.remove(); await say(T.vanished); return endWith(1200); }
      if (res.blocked) { ball.remove(); rep = res.rep ?? rep; inv = res.inv; renderBalls(); await sayBlocked(res); return startAim(); }
      if (res.rep != null) rep = res.rep;
      inv = res.inv;
      if (res.result && res.result !== "miss") berrySel = null; // the treat is used up when the throw connects
      renderBalls();

      if (res.result === "miss" || res.noBall) {
        sfx("miss");
        await done(ball.animate([{ transform: "translate(0,0)", opacity: 1 }, { transform: `translate(${(ex - tx) * 0.6}px,90px) rotate(200deg)`, opacity: 0 }], { duration: 420, easing: "ease-in", fill: "forwards" }));
        ball.remove(); misses = res.misses ?? misses + 1;
        await say(misses === 2 ? T.missSlow : T.miss);
        if (tighten()) await say(T.zoneShrink || "They're losing patience. The sweet spot just got smaller.");
        return afterAttempt(res);
      }

      // hit!
      sfx("hit");
      if (!RM) panel.animate([{ transform: "translate(0,0)" }, { transform: "translate(-4px,2px)" }, { transform: "translate(4px,-2px)" }, { transform: "translate(-2px,1px)" }, { transform: "translate(0,0)" }], { duration: 220 });
      burst(fx, tx, ty, 10, ["#ffffff", "#ffe070", "#ff9a5a"], 50);
      bob?.pause();
      sfx("absorb");
      const absorb = mon.animate([{ transform: "scale(1)", filter: "brightness(1)" }, { transform: "scale(1)", filter: "brightness(6)", offset: 0.35 }, { transform: "scale(0)", filter: "brightness(6)" }], { duration: RM ? 1 : 420, fill: "forwards" });
      await done(absorb);
      // drop to the ground with a bounce
      ball.style.top = gy - BW / 2 + "px";
      ball.style.transformOrigin = "50% 85%";
      await done(ball.animate([{ transform: `translate(0,${ty - gy}px)` }, { transform: "translate(0,0)", offset: 0.55 }, { transform: "translate(0,-14px)", offset: 0.75 }, { transform: "translate(0,0)" }], { duration: RM ? 1 : 520, easing: "ease-in", fill: "forwards" }));
      sfx("hit");
      say("...");
      await sleep(450);
      for (let i = 0; i < res.shakes; i++) {
        sfx("shake");
        await done(ball.animate([{ transform: "rotate(0)" }, { transform: "rotate(-24deg)", offset: 0.25 }, { transform: "rotate(18deg)", offset: 0.6 }, { transform: "rotate(-6deg)", offset: 0.85 }, { transform: "rotate(0)" }], { duration: RM ? 300 : 640, easing: "ease-in-out" }));
        await sleep(RM ? 150 : 420);
      }

      if (res.result === "caught") {
        sfx("click");
        ball.style.filter = "brightness(.75)";
        burst(fx, tx, gy, 12, ["#ffe050", "#ffffff", "#ffb020"], 70, "star", 900);
        await sleep(250);
        sfx("caught");
        try { globalThis.__pkbBuddy?.react("caught"); } catch {}
        await say(T.caught(info.name.toUpperCase()));
        let y = gy - 30, delay = 0;
        floatText(fx, tx, y, `+${res.coins} ¢`, "float big");
        setTimeout(() => sfx("coin"), 200);
        const lines = res.lines.map(([l, v]) => `${l} +${v}`).join("   ");
        const extra = [];
        if (res.isNew) extra.push(T.newEntry);
        if (res.levelUp) extra.push(`LEVEL UP! You're now Lv ${res.levelUp}!`);
        extra.push(...taskLines(res.tasks));
        const giftText = (rw) => Object.entries(rw).map(([k, v]) => k === "coins" ? `${v} coins` : `${v} ${ITEMS[k].name}${v > 1 ? "s" : ""}`).join(", ");
        for (const m of res.milestones || []) extra.push(`MILESTONE! ${m.at} ${PACK.creatures}: "${m.title}". Got ${giftText(m.reward)}!`);
        if (res.secret) extra.push(`${T.secretFound ? T.secretFound(res.secret.found, res.secret.total) : `SECRET FOUND! (${res.secret.found}/${res.secret.total})`} Got ${giftText(res.secret.reward)}!`);
        for (const r of res.stamps || []) extra.push(`ROUTE STAMP! You signed all of ${r.name}. Got ${giftText(r.reward)}!`);
        await sleep(700);
        await say(`${lines}   +${res.xp} XP`);
        for (const x of extra) {
          await sleep(900);
          if (x.startsWith("LEVEL") || x.startsWith("MILESTONE") || x.startsWith("ROUTE") || x.startsWith("SECRET") || x.startsWith("TASK")) { sfx("levelup"); burst(fx, scene.clientWidth / 2, 60, 16, ["#ffe050", "#78d0ff", "#ff7aa8"], 110, "star", 1100); }
          await say(x);
        }
        return endWith(0, true);
      }

      // broke out
      sfx("break");
      burst(fx, tx, gy, 10, ["#ffffff", "#ff6060"], 46);
      ball.remove();
      mon.animate([{ transform: "scale(0)", filter: "brightness(6)" }, { transform: "scale(1.15)", filter: "brightness(2)", offset: 0.6 }, { transform: "scale(1)", filter: "brightness(1)" }], { duration: RM ? 1 : 380, fill: "forwards" });
      bob?.play();
      const lines = T.breakout;
      await say(lines[res.shakes] || lines[1]);
      for (const x of taskLines(res.tasks)) { await sleep(700); sfx("coin"); await say(x); }
      if (res.result === "fled") {
        await sleep(500);
        sfx("flee");
        bob?.cancel();
        await done(mon.animate([{ transform: "translate(0,0)", opacity: 1 }, { transform: "translate(0,-30px)", opacity: 1, offset: 0.3 }, { transform: `translate(${(Math.random() < 0.5 ? -1 : 1) * 70}px,-10px) scale(.4)`, opacity: 0 }], { duration: 600, fill: "forwards" }));
        await say(T.fled(info.name.toUpperCase()));
        return endWith(0);
      }
      if (tighten()) await say(T.zoneShrink || "They're losing patience. The sweet spot just got smaller.");
      return afterAttempt(res);
    }

    async function afterAttempt(res) {
      if (res.out) { await say(T.outOfBalls); return endWith(0); }
      if (!(inv[sel] > 0) || !canPitch(sel)) sel = BALL_ORDER.find((b) => inv[b] > 0 && canPitch(b)) || BALL_ORDER.find((b) => inv[b] > 0) || sel;
      renderBalls();
      await sleep(350);
      startAim();
    }
    function endWith(ms, win) {
      state = "end"; stopAim();
      bar.hidden = true; ballsRow.hidden = true; hint.hidden = true;
      cont.hidden = false; cont.textContent = win ? "NICE! CONTINUE ▶" : "CONTINUE ▶";
      if (ms) setTimeout(finish, ms);
    }
    async function runAway() {
      if (state !== "aim") return;
      state = "end"; stopAim();
      send({ type: "run", encId: enc.id });
      await say(T.ran);
      setTimeout(finish, 600);
    }
    let finished = false;
    async function finish() {
      if (finished) return; finished = true;
      stopAim(); clearTimeout(typing);
      removeEventListener("keydown", onKey, true); onKey = null;
      await done(panel.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.94)" }], { duration: RM ? 1 : 180, fill: "forwards" }));
      bob?.cancel();
      hideTop(ov); ov = null; spawnInfo = null;
      if (ac) { try { ac.close(); } catch {} ac = null; }
    }
  }

  function destroy() {
    dead = true; clearTimeout(despawnTimer); mo?.disconnect();
    if (onKey) removeEventListener("keydown", onKey, true);
    try { host?.remove(); } catch {}
    if (ac) { try { ac.close(); } catch {} }
    spawnEl = ov = null;
  }

  globalThis.__pkbGame = { spawn, destroy, busy: () => !!(spawnEl || ov) };
})();

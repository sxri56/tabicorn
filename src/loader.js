// Always-on content script. Idle cost: a few passive listeners + at most one timer.
// It never touches the DOM. When the global spawn time arrives on a visible, focused tab,
// it asks the service worker to "claim" the spawn; the SW injects game.js only then.
(() => {
  if (globalThis.__pkbL || window.top !== window) return;
  globalThis.__pkbL = 1;
  if (chrome.extension?.inIncognitoContext) return;

  let t = 0, dead = false, lastKey = 0;
  const G = () => globalThis.__pkbGame;
  const vis = () => document.visibilityState === "visible" && !document.prerendering;
  const kill = () => { dead = true; clearTimeout(t); try { G()?.destroy(); } catch {} };
  const send = (m) => {
    try { return chrome.runtime.sendMessage(m).catch(() => { if (!chrome.runtime?.id) kill(); return null; }); }
    catch { kill(); return Promise.resolve(null); }
  };

  function arm() {
    clearTimeout(t);
    if (dead || !vis()) return;
    let p;
    try { p = chrome.storage.local.get("sched"); } catch { return kill(); }
    p.then(({ sched }) => {
      if (dead || !vis()) return;
      const at = sched?.nextSpawnAt ?? Date.now() + 60e3;
      clearTimeout(t);
      // Never pop the instant a page opens, even if the spawn is overdue.
      t = setTimeout(tryClaim, Math.max(at - Date.now(), 1500 + Math.random() * 3500));
    }, kill);
  }

  // Returns 0 if OK to spawn, "focus" to wait for focus, or a retry delay in ms.
  function blocked() {
    if (!document.hasFocus()) return "focus";
    if (document.fullscreenElement || document.querySelector(":modal")) return 20e3;
    const ae = document.activeElement;
    const typing = Date.now() - lastKey < 3e3 || (ae && (ae.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) && Date.now() - lastKey < 15e3);
    if (typing) return 4e3;
    if (globalThis.visualViewport?.scale > 1.5) return 20e3;
    if (G()?.busy()) return 30e3;
    return 0;
  }

  async function tryClaim() {
    if (dead || !vis()) return;
    const b = blocked();
    if (b === "focus") { addEventListener("focus", arm, { once: true }); return; }
    if (b) { t = setTimeout(tryClaim, b); return; }
    const r = await send({ type: "claim", hasGame: !!G() });
    if (!r || dead) return;
    if (r.enc && G()) G().spawn(r);
    else arm();
  }

  addEventListener("keydown", () => { lastKey = Date.now(); }, { capture: true, passive: true });
  document.addEventListener("visibilitychange", arm);
  addEventListener("pagehide", () => clearTimeout(t));
  addEventListener("pageshow", (e) => { if (e.persisted) arm(); });
  if (document.prerendering) document.addEventListener("prerenderingchange", arm, { once: true });
  try { chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.sched) arm(); }); } catch {}
  arm();
})();

// Generates throwaway art for content/example/ so the engine runs from a fresh clone.
// The repo ships code only: real game art lives in gitignored packs and is never committed.
//   node tools/make-example-pack.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import path from "node:path";

const OUT = path.resolve("content/example/assets");
const { NAMES } = await import(pathToFileURL(path.resolve("content/example/pack.js")).href);

// ---------- tiny PNG encoder (RGBA8) ----------
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, px) { // px: Uint8Array w*h*4
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(px.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
class Img {
  constructor(w, h) { this.w = w; this.h = h; this.p = new Uint8Array(w * h * 4); }
  set(x, y, c) { if (x < 0 || y < 0 || x >= this.w || y >= this.h) return; this.p.set(c, (y * this.w + x) * 4); }
  get(x, y) { const i = (y * this.w + x) * 4; return this.p.slice(i, i + 4); }
  alpha(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : this.p[(y * this.w + x) * 4 + 3]; }
  save(f) { writeFileSync(f, png(this.w, this.h, this.p)); }
  scaled(s) { const o = new Img(this.w * s, this.h * s); for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) o.set(x, y, this.get(Math.floor(x / s), Math.floor(y / s))); return o; }
}
const K = [32, 32, 40, 255];
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hsl(h, s, l) {
  const f = (n) => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4), 255];
}
function outline(img) {
  const add = [];
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++)
    if (!img.alpha(x, y) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => img.alpha(x + dx, y + dy))) add.push([x, y]);
  for (const [x, y] of add) img.set(x, y, K);
}

// ---------- creatures: symmetric cellular-automaton blobs with eyes ----------
function creature(seed, size) {
  const r = rng(seed), hw = size / 2;
  let g;
  for (let tries = 0; tries < 50; tries++) {
    g = Array.from({ length: size }, (_, y) => Array.from({ length: hw }, (_, x) => {
      const dx = (hw - 1 - x) / hw, dy = Math.abs(y - size * 0.55) / (size / 2);
      return r() < 0.92 - 0.75 * Math.pow(dx * dx + dy * dy, 0.6) ? 1 : 0;
    }));
    for (let it = 0; it < 3; it++) {
      g = g.map((row, y) => row.map((_, x) => {
        let c = 0;
        for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) {
          if (yy < 0 || yy >= size) continue;
          const xm = xx < hw ? xx : 2 * hw - 1 - xx;
          if (xm >= 0 && xm < hw) c += g[yy][xm];
        }
        return c >= 5 ? 1 : 0;
      }));
    }
    const n = g.flat().filter(Boolean).length;
    if (n > hw * size * 0.3) break;
  }
  const hue = r(), base = hsl(hue, 0.6, 0.55), dark = hsl(hue, 0.6, 0.38), light = hsl(hue, 0.6, 0.72), belly = hsl(hue, 0.3, 0.84);
  const img = new Img(size + 2, size + 2);
  let top = size, bot = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (g[y][x < hw ? x : size - 1 - x]) { top = Math.min(top, y); bot = Math.max(bot, y); }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (!g[y][x < hw ? x : size - 1 - x]) continue;
    const t = (y - top) / Math.max(1, bot - top);
    let c = t < 0.25 ? light : t < 0.75 ? base : dark;
    if (t > 0.55 && t < 0.9 && Math.abs(x + 0.5 - hw) < size * 0.13) c = belly;
    img.set(x + 1, y + 1, c);
  }
  outline(img);
  const ey = top + Math.max(2, Math.round((bot - top) * 0.32)) + 1;
  for (let off = 2; off < hw; off++) {
    const xl = hw - off + 1, xr = hw + off;
    if (img.alpha(xl, ey) && img.alpha(xr, ey) && img.alpha(xl, ey + 1) && img.alpha(xr, ey + 1)) {
      for (const x of [xl, xr]) { img.set(x, ey, [255, 255, 255, 255]); img.set(x, ey + 1, [24, 24, 32, 255]); }
      break;
    }
  }
  return img;
}

// ---------- items: plain shapes ----------
function orb(rgb) {
  const S = 18, img = new Img(S, S), c = (S - 1) / 2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x - c, y - c);
    if (d > 8.6) continue;
    if (d > 7.6) { img.set(x, y, K); continue; }
    const l = 1.25 - (0.6 * y) / S;
    let col = rgb.map((v) => Math.min(255, Math.round(v * l))).concat(255);
    if (Math.hypot(x - c + 3, y - c + 3) < 2.2) col = [255, 255, 255, 255];
    img.set(x, y, col);
  }
  return img;
}
function shape(rgb, inside) { // square-ish token for treats / buffs
  const S = 16, img = new Img(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (inside(x - 7.5, y - 7.5)) img.set(x, y, rgb.concat(255));
  outline(img);
  return img;
}
const star = (x, y) => { const a = Math.atan2(y, x), r = Math.hypot(x, y); return r < 3.3 + 3.2 * Math.abs(Math.cos(2.5 * a)); };

mkdirSync(`${OUT}/sprites/main`, { recursive: true });
mkdirSync(`${OUT}/items`, { recursive: true });
mkdirSync(`${OUT}/icons`, { recursive: true });
for (let i = 1; i < NAMES.length; i++) creature(4242 + i * 7919, 26 + (i % 3) * 4).save(`${OUT}/sprites/main/${i}.png`);
orb([90, 160, 230]).save(`${OUT}/items/ball-1.png`);
orb([100, 200, 110]).save(`${OUT}/items/ball-2.png`);
orb([235, 175, 60]).save(`${OUT}/items/ball-3.png`);
orb([170, 90, 220]).save(`${OUT}/items/ball-4.png`);
shape([230, 150, 90], (x, y) => Math.hypot(x, y * 1.4) < 6.5).save(`${OUT}/items/treat-1.png`);
shape([245, 200, 60], (x, y) => Math.hypot(x, y * 1.4) < 6.5).save(`${OUT}/items/treat-2.png`);
shape([120, 200, 230], (x, y) => Math.abs(x) + Math.abs(y) < 7).save(`${OUT}/items/lure.png`);
shape([255, 210, 70], star).save(`${OUT}/items/boost.png`);
shape([245, 200, 40], (x, y) => Math.hypot(x, y) < 6).save(`${OUT}/items/coin.png`);
const icon = orb([90, 160, 230]);
for (const s of [16, 32, 48, 128]) { const k = Math.max(1, Math.round(s / 18)); const im = icon.scaled(k); const out = new Img(s, s); for (let y = 0; y < Math.min(s, im.h); y++) for (let x = 0; x < Math.min(s, im.w); x++) out.set(x + Math.floor((s - im.w) / 2), y + Math.floor((s - im.h) / 2), im.get(x, y)); out.save(`${OUT}/icons/icon${s}.png`); }
console.log(`✓ Example art generated in content/example/assets (${NAMES.length - 1} creatures). It's gitignored; regenerate any time.`);

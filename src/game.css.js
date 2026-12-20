// Styles live inside the closed shadow root (adoptedStyleSheets), so pages can't touch them.
export const CSS = `
*{box-sizing:border-box}
[hidden]{display:none!important}
.spawn,.ov{font-family:ui-monospace,"SFMono-Regular","Cascadia Mono",Menlo,Consolas,monospace;font-weight:700;color:#202028;letter-spacing:.4px}
/* top-layer popovers: reset UA popover styles; only display when open */
.spawn{position:fixed;inset:auto;margin:0;padding:0;border:0;background:transparent;overflow:visible;width:auto;height:auto;pointer-events:none}
.spawn:popover-open,.spawn.nopop{display:block}
.spawn.nopop{z-index:2147483647}
.mon-btn{all:unset;display:block;position:relative;cursor:pointer;pointer-events:auto;transition:transform .15s ease,filter .15s ease;-webkit-tap-highlight-color:transparent}
.mon-btn:hover{transform:scale(1.08);filter:drop-shadow(0 0 6px rgba(255,255,255,.95)) drop-shadow(0 0 2px #ffe060)}
.mon-btn:focus-visible{outline:3px solid #3a7be0;outline-offset:4px}
.mon{display:block;position:relative;image-rendering:pixelated;filter:drop-shadow(0 2px 0 rgba(0,0,0,.18))}
.shiny{filter:hue-rotate(160deg) saturate(1.5) drop-shadow(0 0 4px #fff6a0)!important}
.shadow{position:absolute;left:18%;right:18%;bottom:-5px;height:9px;border-radius:50%;background:radial-gradient(rgba(0,0,0,.32),rgba(0,0,0,0) 70%)}
.bubble{position:absolute;left:50%;top:-30px;transform:translate(-50%,0);background:#fff;border:3px solid #202028;padding:0 7px;font-size:17px;line-height:20px;color:#e03030;pointer-events:none;opacity:0;box-shadow:3px 3px 0 rgba(0,0,0,.25)}

.ov{position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:rgba(8,10,22,.55);overflow:hidden;pointer-events:auto;align-items:center;justify-content:center}
.ov:popover-open,.ov.nopop{display:flex}
.ov.nopop{z-index:2147483647}
.panel{width:min(430px,94vw);background:#f8f8e8;border:4px solid #202028;padding:10px;user-select:none;box-shadow:inset 0 0 0 3px #f8f8e8,inset 0 0 0 6px #b8b8a0,10px 10px 0 rgba(0,0,0,.35)}
.top{display:flex;align-items:center;gap:6px}
.badge{color:#fff;font-size:10px;padding:3px 6px;border:2px solid #202028;text-shadow:1px 1px 0 rgba(0,0,0,.4);white-space:nowrap}
.title{flex:1;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ibtn{all:unset;cursor:pointer;border:2px solid #202028;background:#fff;padding:2px 7px;font:inherit;font-size:12px;line-height:18px}
.ibtn:hover{background:#ffe58a}
.ibtn.run{background:#e85848;color:#fff}
.ibtn.run:hover{background:#ff6a5a}
.scene{position:relative;height:240px;margin:8px 0;border:3px solid #202028;overflow:hidden;cursor:crosshair;
 background:repeating-linear-gradient(90deg,rgba(0,0,0,.04) 0 6px,transparent 6px 12px) 0 60%/100% 40% no-repeat,linear-gradient(#9fd6ff 0%,#dff3ff 58%,#9ad072 58%,#72b052 100%)}
.ground{position:absolute;left:50%;bottom:30px;width:210px;height:36px;margin-left:-105px;border-radius:50%;background:#5e9e48;box-shadow:inset 0 -5px 0 #4a8238}
.monwrap{position:absolute;left:0;right:0;bottom:48px;display:flex;justify-content:center;pointer-events:none}
.bigmon{display:block;image-rendering:pixelated;transform-origin:50% 75%}
.fx{position:absolute;inset:0;pointer-events:none}
.qual{position:absolute;left:50%;top:30%;font-size:30px;white-space:nowrap;opacity:0;pointer-events:none;color:#fff;
 text-shadow:3px 0 #202028,-3px 0 #202028,0 3px #202028,0 -3px #202028,3px 3px #202028,-3px -3px #202028,3px -3px #202028,-3px 3px #202028,5px 5px 0 rgba(0,0,0,.3)}
.q-excellent{color:#ffd23a}.q-great{color:#6ad15a}.q-nice{color:#6ab0ff}.q-miss{color:#ff6a5a}
.tball{position:absolute;width:36px;height:36px;image-rendering:pixelated}
.px{position:absolute;width:6px;height:6px;margin:-3px}
.spark{position:absolute;width:4px;height:4px;margin:-2px;box-shadow:0 0 6px 2px rgba(255,255,220,.9)}
.star{position:absolute;width:12px;height:12px;margin:-6px;clip-path:polygon(50% 0,61% 38%,100% 50%,61% 62%,50% 100%,39% 62%,0 50%,39% 38%)}
.float{position:absolute;font-size:16px;white-space:nowrap;color:#ffd23a;pointer-events:none;
 text-shadow:2px 0 #202028,-2px 0 #202028,0 2px #202028,0 -2px #202028,2px 2px #202028,-2px -2px #202028}
.float.big{font-size:24px}
.msg{position:relative;min-height:58px;background:#fff;border:3px solid #202028;padding:9px 12px;font-size:13px;line-height:1.5;
 box-shadow:inset 0 0 0 2px #fff,inset 0 0 0 4px #6878a8}
.caret{position:absolute;right:8px;bottom:4px;font-style:normal;font-size:10px;animation:blink 1s steps(1) infinite}
.caret::after{content:"▼"}
@keyframes blink{50%{opacity:0}}
.bar{position:relative;height:24px;margin-top:10px;border:3px solid #202028;transition:opacity .2s;
 background:linear-gradient(90deg,#d85a4a 0 10%,#cfcfba 10% 26%,#6fa8e0 26% 38%,#5cbf5c 38% 46%,#f2c230 46% 54%,#5cbf5c 54% 62%,#6fa8e0 62% 74%,#cfcfba 74% 90%,#d85a4a 90% 100%)}
.cursor{position:absolute;top:-7px;left:0;width:4px;height:32px;background:#202028;box-shadow:0 0 0 1px #fff;will-change:transform}
.busy .bar{opacity:.45}
.ballbtn.nogo{opacity:.4;filter:grayscale(.8)}
.balls{display:flex;gap:6px;margin-top:9px;justify-content:center;flex-wrap:wrap}
.ballbtn{all:unset;cursor:pointer;display:flex;align-items:center;gap:3px;padding:2px 8px 2px 4px;border:2px solid #202028;background:#fff;font:inherit;font-size:12px}
.ballbtn.sel{background:#ffe58a;box-shadow:inset 0 0 0 2px #f2c230}
.ballbtn:disabled{opacity:.4;cursor:default}
.bicon{image-rendering:pixelated;display:block}
.sep{width:2px;align-self:stretch;background:#c8c8b0;margin:0 2px}
.ballbtn.berry.sel{background:#ffd0e0;box-shadow:inset 0 0 0 2px #e84878}
.chip{display:flex;align-items:center;gap:2px;background:#fff6c8;border:2px solid #202028;padding:1px 5px;font-size:11px}
.float.heart{color:#ff5f8a;font-size:22px}
.hint{font-size:9px;color:#707060;text-align:center;margin-top:7px}
.cont{all:unset;display:block;margin:10px auto 0;padding:8px 18px;background:#3a7be0;color:#fff;border:3px solid #202028;font:inherit;font-size:13px;cursor:pointer;box-shadow:4px 4px 0 rgba(0,0,0,.25)}
.cont:hover{background:#4c8cf0}
@media (prefers-reduced-motion:reduce){.caret{animation:none}}
`;

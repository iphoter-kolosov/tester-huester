import type { Labels } from './labels'
import { colorKey, TOOL_ORDER } from './layout'
import { TOOL_ICONS } from './glyphs'

export const BAR_CSS = `
:host, * { box-sizing: border-box; }
.bar { display: flex; align-items: center; gap: 12px; padding: 10px 12px 10px 16px; background: #131a2b; color: #e6edf7; border: 1px solid #b91c1c; border-radius: 12px; font: 13px system-ui, sans-serif; box-shadow: 0 20px 50px -12px rgba(0,0,0,.7); }
.dot { width: 10px; height: 10px; border-radius: 50%; background: #ef4444; animation: thpulse 1.2s infinite; }
@keyframes thpulse { 0% { box-shadow: 0 0 0 0 rgba(239,68,68,.6); } 70% { box-shadow: 0 0 0 8px rgba(239,68,68,0); } 100% { box-shadow: 0 0 0 0 rgba(239,68,68,0); } }
.lbl { font-weight: 700; }
.tm { font-variant-numeric: tabular-nums; color: #8ea0bd; font-weight: 800; min-width: 36px; }
.stop { height: 32px; padding: 0 14px; border: 0; border-radius: 9px; background: #b91c1c; color: #fff; font-weight: 800; cursor: pointer; }
.stop:hover { background: #dc2626; }
`

const css = `
:host { all: initial; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
dialog { width: 98vw; height: 96dvh; margin: auto; max-width: none; max-height: none; padding: 0; overflow: hidden;
  color-scheme: dark; color: #e6edf7; background: #131a2b; border: 1px solid #223049; border-radius: 14px; font: 14px system-ui, sans-serif; }
dialog::backdrop { background: rgba(3,7,18,.82); }
button, select { cursor: pointer; }
.wrap { height: 100%; position: relative; display: flex; flex-direction: column; gap: 8px; padding: 10px; }
.head { display: flex; align-items: center; gap: 10px; flex: 0 0 auto; min-width: 0; }
.title { font-weight: 800; white-space: nowrap; }
.target { font-size: 11.5px; font-weight: 700; color: #8ea0bd; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.recst { font-size: 11.5px; font-weight: 800; white-space: nowrap; margin-left: auto; }
.recst.ok { color: #34d399; }
.recst.warn { color: #fbbf24; }
.ctxhint { font-size: 11.5px; font-weight: 700; color: #8ea0bd; white-space: nowrap; }
.ctxhint b { color: #38bdf8; }

/* Restored-draft bar — amber, same wording rules as the overlay: "here is something you left behind". */
.rest { display: none; align-items: center; gap: 10px; flex: 0 0 auto; padding: 7px 12px; border: 1px solid #a16207; background: rgba(161,98,7,.16); border-radius: 10px; font-size: 12.5px; font-weight: 700; color: #fcd34d; }
.rest.on { display: flex; }
.rest b { color: #fff; }

/* Two columns. The rail keeps its width and scrolls internally when the window is short; the canvas is
   the only thing that flexes, so nothing is ever pushed out of reach at 1366x768 or 1024x600. */
.body { display: flex; gap: 10px; flex: 1 1 auto; min-height: 0; }
.rail { flex: 0 0 264px; width: 264px; display: flex; flex-direction: column; gap: 7px; min-height: 0; }
.railscroll { flex: 0 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 9px; overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; padding-right: 3px; }
.railscroll::-webkit-scrollbar { width: 6px; }
.railscroll::-webkit-scrollbar-thumb { background: #2b3a55; border-radius: 3px; }
.railfoot { flex: 0 0 auto; display: flex; flex-direction: column; gap: 6px; padding-top: 7px; border-top: 1px solid #223049; }
.main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 8px; min-height: 0; }

.grp { display: flex; flex-direction: column; gap: 5px; }
.grpttl { display: flex; align-items: center; gap: 6px; font-size: 9.5px; font-weight: 800; color: #8ea0bd; text-transform: uppercase; letter-spacing: .05em; }
.grpkey { color: #64748b; font-weight: 700; font-size: 9px; text-transform: none; letter-spacing: 0; }
.cnt { margin-left: auto; color: #e6edf7; font-weight: 800; text-transform: none; letter-spacing: 0; font-size: 10.5px; }
.cnt.full { color: #fbbf24; }

/* ── the shot strip: the main screenshot plus up to ten attachments ── */
.strip { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.sh { position: relative; border: 1px solid #223049; background: #0f1626; border-radius: 9px; padding: 0; overflow: hidden; cursor: pointer; aspect-ratio: 16 / 10; }
.sh:hover { border-color: #38bdf8; }
.sh.on { border-color: #0a84ff; box-shadow: 0 0 0 1px #0a84ff inset; }
.sh img { display: block; width: 100%; height: 100%; object-fit: cover; }
.sh .no { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; color: #64748b; font-size: 10.5px; font-weight: 700; }
.sh .n { position: absolute; left: 4px; top: 4px; padding: 1px 6px; border-radius: 6px; background: rgba(3,7,18,.82); color: #e6edf7; font-size: 10px; font-weight: 800; }
.sh .marks { position: absolute; right: 4px; top: 4px; padding: 1px 6px; border-radius: 6px; background: rgba(10,132,255,.85); color: #fff; font-size: 10px; font-weight: 800; }
.sh .cap { position: absolute; left: 0; right: 0; bottom: 0; padding: 3px 5px; background: rgba(3,7,18,.82); color: #cbd5e1; font-size: 9.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sh .cap.empty { color: #f59e0b; }
.shops { display: flex; gap: 3px; }
.shops button { flex: 1; height: 20px; border: 1px solid #223049; background: #0f1626; color: #8ea0bd; border-radius: 5px; font-size: 10px; font-weight: 800; cursor: pointer; padding: 0; }
.shops button:hover:not(:disabled) { color: #e6edf7; border-color: #38bdf8; }
.shops button:disabled { opacity: .3; cursor: default; }
.shops button.del:hover { border-color: #ef4444; color: #fca5a5; }
.shitem { display: flex; flex-direction: column; gap: 3px; }

.rowx { display: flex; gap: 5px; flex-wrap: wrap; }
.tools { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; }
.tools .tb { height: 30px; padding: 0; display: inline-flex; align-items: center; justify-content: center; }
.tb { height: 30px; padding: 0 5px; border: 1px solid #223049; background: #0f1626; color: #e6edf7; border-radius: 8px; font-size: 12.5px; font-weight: 700; cursor: pointer; }
.tb.on { border-color: #0a84ff; background: #0a84ff; color: #fff; }
.tb:disabled { opacity: .4; cursor: default; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }

/* colour + width scales, identical to the overlay's */
.cbar { position: relative; height: 22px; border-radius: 6px; cursor: pointer; user-select: none; border: 1px solid #223049;
  background: linear-gradient(to right,
    #ff3b30 0%, #ff3b30 8.33%, #ff9500 8.33%, #ff9500 16.66%, #ffcc00 16.66%, #ffcc00 25%,
    #34c759 25%, #34c759 33.33%, #00c7be 33.33%, #00c7be 41.66%, #0a84ff 41.66%, #0a84ff 50%,
    #5856d6 50%, #5856d6 58.33%, #af52de 58.33%, #af52de 66.66%, #ff2d55 66.66%, #ff2d55 75%,
    #ffffff 75%, #ffffff 83.33%, #8e8e93 83.33%, #8e8e93 91.66%, #0c1526 91.66%, #0c1526 100%); }
.cknob { position: absolute; top: 50%; width: 18px; height: 18px; margin: -9px 0 0 -9px; border-radius: 50%; background: currentColor; border: 2px solid #fff; box-shadow: 0 0 0 1px #0f1626, 0 2px 6px rgba(0,0,0,.6); pointer-events: none; transition: left .06s linear; }
.wbar { position: relative; height: 28px; border-radius: 6px; cursor: pointer; user-select: none; background: #0f1626; border: 1px solid #223049; padding: 0 12px; display: flex; align-items: center; }
.wwedge { flex: 1; height: 18px; clip-path: polygon(0 45%, 100% 0, 100% 100%, 0 55%); background-color: #e6edf7; opacity: .85; border-radius: 3px; }
.wknob { position: absolute; top: 50%; width: 16px; height: 16px; margin: -8px 0 0 -8px; border-radius: 50%; background: #0a84ff; border: 2px solid #fff; box-shadow: 0 0 0 1px #0f1626, 0 2px 6px rgba(0,0,0,.6); pointer-events: none; transition: left .06s linear; }
.wtags { display: flex; justify-content: space-between; padding: 0 2px; font-size: 9.5px; font-weight: 700; color: #8ea0bd; }


/* video block */
.vid { display: flex; flex-direction: column; gap: 6px; padding: 8px 9px; border: 1px solid #223049; border-radius: 10px; background: #0f1626; }
.vidst { font-size: 11.5px; font-weight: 700; color: #8ea0bd; line-height: 1.35; }
.vidst.ok { color: #34d399; }
.vidst.live { color: #fca5a5; }

.btn { height: 36px; padding: 0 16px; border: 0; border-radius: 10px; background: #0a84ff; color: #fff; font-weight: 800; font-size: 13px; cursor: pointer; width: 100%; }
.btn:disabled { opacity: .5; cursor: default; }
.ghost { background: transparent; border: 1px solid #223049; color: #e6edf7; }
.ghost:hover:not(:disabled) { border-color: #38bdf8; }
.ghost.danger:hover:not(:disabled) { border-color: #ef4444; color: #fca5a5; }
/* pre-line: a server refusal arrives as several lines (it carries the roster) and is worth reading whole;
   the cap keeps it from pushing the Send button out of the rail */
.msg { color: #8ea0bd; font-size: 12px; line-height: 1.3; min-height: 15px; white-space: pre-line; max-height: 160px; overflow-y: auto; }
.msg.err { color: #ff6b6b; }
.msg.warn { color: #fbbf24; }
.msg.ok { color: #34d399; }
.msg a { color: #38bdf8; }
.khint { font-size: 10.5px; font-weight: 700; color: #64748b; line-height: 1.35; }
.khint b { color: #8ea0bd; }

/* canvas stage — flexes, never scrolls */
.cvwrap { flex: 1 1 auto; min-height: 90px; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.canvas { display: block; max-width: 100%; max-height: 100%; border-radius: 10px; border: 1px solid #223049; background: #0f1626; touch-action: none; cursor: none; }
.canvas[hidden] { display: none; }
/* Lives INSIDE .cvwrap so the stage keeps its single flexing child whether or not there is a picture. */
.noimg { display: none; width: 100%; height: 100%; align-items: center; justify-content: center; border: 1px dashed #2b3a55; border-radius: 10px; color: #64748b; font-weight: 700; text-align: center; padding: 20px; }
.noimg.on { display: flex; }
.noimg b { color: #8ea0bd; display: block; margin-bottom: 4px; }

.capwrap { display: none; flex: 0 0 auto; align-items: center; gap: 8px; }
.capwrap.on { display: flex; }
.capwrap label { font-size: 10px; font-weight: 800; color: #8ea0bd; text-transform: uppercase; letter-spacing: .05em; white-space: nowrap; }
.capin { flex: 1 1 auto; min-width: 0; height: 32px; padding: 0 11px; background: #0f1626; border: 1px solid #223049; border-radius: 9px; color: #e6edf7; font: inherit; outline: none; }
.capin:focus { border-color: #38bdf8; }
.note { width: 100%; flex: 0 0 22%; min-height: 62px; padding: 9px 12px; background: #0f1626; border: 1px solid #223049; border-radius: 10px; color: #e6edf7; font: inherit; line-height: 1.45; resize: none; outline: none; }
.note:focus { border-color: #38bdf8; }

/* live tool glyph following the pointer (the system cursor is hidden over the canvas) */
.tcur { position: fixed; z-index: 40; pointer-events: none; display: none; width: 22px; height: 22px; color: #e6edf7; filter: drop-shadow(0 1px 2px rgba(0,0,0,.9)); }
.tcur.on { display: block; }
.tcur svg { display: block; width: 22px; height: 22px; }
.tcur svg .fill { fill: currentColor; stroke: #0b1220; stroke-width: 1.2; stroke-linejoin: round; }
.tcur svg .stroke { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; paint-order: stroke; }
.tcur svg .shadow { fill: none; stroke: #0b1220; stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; }
.tcur[data-tool="rect"], .tcur[data-tool="arrow"], .tcur[data-tool="ellipse"], .tcur[data-tool="text"] { transform: translate(-11px, -11px); }
.tcur[data-tool="crop"] { transform: translate(0, 0); }
.tcur[data-tool="draw"] { transform: translate(-1px, -20px); }
.tcur[data-tool="eraser"] { display: none !important; }

/* text tool popover */
.tin { position: fixed; z-index: 42; display: none; flex-direction: column; gap: 6px; padding: 8px; background: #0f1626; border: 1px solid #0a84ff; border-radius: 10px; box-shadow: 0 10px 30px rgba(0,0,0,.6); }
.tin input { width: 260px; height: 32px; padding: 0 10px; background: #131a2b; border: 1px solid #223049; border-radius: 7px; outline: none; color: #e6edf7; font: 800 15px system-ui, sans-serif; }
.tinrow { display: flex; align-items: center; gap: 6px; }
.tinsz { display: inline-flex; gap: 4px; }
.tinsz button { width: 26px; height: 24px; border: 1px solid #223049; background: #131a2b; color: #e6edf7; border-radius: 6px; font-weight: 800; font-size: 12px; cursor: pointer; }
.tinsz button.on { border-color: #0a84ff; background: #0a84ff; color: #fff; }
.tinhint { margin-left: auto; font-size: 11px; color: #8ea0bd; font-weight: 700; white-space: nowrap; }
.tinhint b { color: #38bdf8; }
.tmark { position: fixed; z-index: 41; display: none; width: 12px; height: 12px; margin: -6px 0 0 -6px; pointer-events: none; border: 2px solid #0a84ff; border-radius: 50%; box-shadow: 0 0 0 2px rgba(3,7,18,.6); }

/* drag-and-drop target covering the whole window */
.drop { position: fixed; inset: 0; z-index: 50; display: none; align-items: center; justify-content: center; background: rgba(10,132,255,.14); backdrop-filter: blur(2px); border: 3px dashed #0a84ff; font-size: 18px; font-weight: 800; color: #e6edf7; }
.drop.on { display: flex; }

/* Short windows: tighten, never clip. */
@media (max-height: 800px) {
  .note { flex-basis: 18%; min-height: 52px; }
  .strip { gap: 5px; }
}
@media (max-height: 660px) {
  .wrap { gap: 6px; padding: 8px; }
  .khint { display: none; }
  .rail { flex-basis: 236px; width: 236px; }
  .note { flex-basis: 16%; min-height: 46px; }
  .btn { height: 32px; }
}
@media (max-width: 1120px) {
  .rail { flex-basis: 226px; width: 226px; }
  .target { display: none; }
}
.kbtn { width: 26px; height: 26px; border-radius: 50%; border: 1px solid #2b3a55; background: #0f1626; color: #e6edf7; font-weight: 800; cursor: pointer; }
.kpop { display: block; position: absolute; z-index: 15; top: 48px; right: 12px; width: min(360px, 90vw); padding: 12px 14px; background: #131a2b; border: 1px solid #2b3a55; border-radius: 12px; box-shadow: 0 14px 34px rgba(0,0,0,.6); font-size: 12.5px; line-height: 1.5; }
.kpop b { color: #38bdf8; display: inline-block; min-width: 104px; }
.kpop h4 { margin: 8px 0 4px; font-size: 12px; color: #8ea0bd; }
.ver { font-size: 11px; color: #64748b; font-weight: 600; }
.upd { display: none; font-size: 11.5px; font-weight: 800; color: #0b1220; background: #fbbf24; border-radius: 999px; padding: 3px 10px; text-decoration: none; white-space: normal; }
.upd.on { display: inline-block; }
.clip { display: none; flex-direction: column; gap: 6px; padding: 8px 9px; border: 1px solid #223049; border-radius: 10px; background: #0f1626; }
.clip.on { display: flex; }
.clipq { font-size: 11.5px; font-weight: 700; line-height: 1.3; }
.clipq b { color: #38bdf8; }
.clipst { font-size: 11px; font-weight: 700; color: #34d399; line-height: 1.3; }
.clipst.off { color: #8ea0bd; }
.clipbtns { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
.clipb2 { height: 28px; padding: 0 6px; border: 1px solid #223049; background: #131a2b; color: #e6edf7; border-radius: 8px; font-size: 11.5px; font-weight: 700; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.clipb2:hover { border-color: #38bdf8; }
.clipb2.pri { border-color: #0a84ff; background: #0a84ff; color: #fff; grid-column: 1 / -1; }

/* the trim editor: a real player with in/out marks, shown INSTEAD of the annotation screen (same card, so the
   tester never loses the report they were writing) */
.wrap.editing > .body { display: none; }
.ed { display: none; flex-direction: column; gap: 10px; }
.wrap.editing .ed { display: flex; flex: 1 1 auto; min-height: 0; overflow: auto; }
.edhead { display: flex; align-items: center; gap: 10px; }
.edttl { font-weight: 800; }
.edhint { font-size: 11.5px; color: #8ea0bd; font-weight: 700; }
/* The stage takes ALL the room the editor has left (it is the thing the tester is actually looking at), and
   the recorded frame is scaled to fit inside it and centred. Sizing it from a fraction of the window made the
   preview a 460x220 thumbnail of a 1536x735 recording — too small to tell what you were cutting. */
.edstage { position: relative; flex: 1 1 auto; min-height: 220px; background: #fff; border: 1px solid #223049; border-radius: 10px; overflow: hidden; }
.edstage .replayer-wrapper { position: absolute; top: 50%; left: 50%; transform-origin: center center; }
.edstage iframe { border: 0; background: #fff; }
/* rrweb's own stylesheet lives outside this shadow root, so the replayed cursor needs re-declaring here. */
.edstage .replayer-mouse { position: absolute; width: 20px; height: 20px; margin: -10px 0 0 -10px; border-radius: 50%; background: rgba(10,132,255,.35); border: 2px solid #0a84ff; box-shadow: 0 0 0 2px rgba(255,255,255,.6); transition: left .12s linear, top .12s linear; z-index: 3; pointer-events: none; }
.edstage .replayer-mouse.active::after { content: ''; position: absolute; inset: -6px; border: 2px solid #0a84ff; border-radius: 50%; animation: thclick .3s ease-out; }
@keyframes thclick { from { transform: scale(.4); opacity: 1 } to { transform: scale(1.4); opacity: 0 } }
.edbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.edplay { width: 42px; height: 34px; border: 1px solid #223049; background: #0f1626; color: #e6edf7; border-radius: 9px; font-size: 14px; cursor: pointer; }
.edplay:hover { border-color: #38bdf8; }
.edt { font-size: 12px; font-weight: 800; color: #8ea0bd; font-variant-numeric: tabular-nums; min-width: 40px; }
.edtrack { position: relative; flex: 1; min-width: 220px; height: 34px; display: flex; align-items: center; }
.edsel { position: absolute; top: 9px; height: 16px; background: rgba(10,132,255,.28); border-left: 2px solid #0a84ff; border-right: 2px solid #0a84ff; pointer-events: none; border-radius: 2px; }
.edseek { width: 100%; accent-color: #38bdf8; cursor: pointer; }
.edmark { height: 30px; padding: 0 11px; border: 1px solid #223049; background: #0f1626; color: #e6edf7; border-radius: 8px; font-size: 12px; font-weight: 700; cursor: pointer; white-space: nowrap; }
.edmark:hover { border-color: #0a84ff; }
.edsum { font-size: 12px; font-weight: 700; color: #e6edf7; white-space: nowrap; }
.edsum b { color: #38bdf8; }
.edfoot { display: flex; align-items: center; gap: 10px; }
.head .x, .restx, select { background: #0f1626; color: inherit; border: 1px solid #2b3a55; border-radius: 7px; padding: 5px; font: inherit; }
.restx, .head .x { margin-left: auto; }
.grp select { margin-left: auto; text-transform: none; font-size: 11px; }
.grp { flex-shrink: 0; }
.railscroll { flex: 1; overscroll-behavior: contain; }
.kpop { max-height: 80%; overflow: auto; }
.cbar, .wbar { touch-action: none; }
.clipbtns .vdrop { grid-column: 1 / -1; }
.head { flex-wrap: wrap; }
.ctxhint { white-space: normal; }
.khint { color: #9daecc; }
.note, .capin, .tin input { user-select: text; }
.canvas { user-select: none; pointer-events: auto; }
.msg:empty, .ver:empty, .target:empty { display: none; }
@media (max-width: 760px) {
  dialog { width: 100vw; height: 100dvh; border-radius: 0; }
  .head { gap: 5px; }
  .title, .khint { display: none; }
  .body { flex-direction: column-reverse; gap: 6px; }
  .main { flex: 1; min-height: 145px; }
  .rail { width: 100%; flex: 0 1 36%; }
  .railscroll { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .railfoot { display: grid; grid-template-columns: 1fr 1fr; }
  .msg { grid-column: 1 / -1; max-height: 50px; }
  .note { min-height: 48px; font-size: 16px; }
  .recst { white-space: normal; font-size: 10px; }
  .grpkey { display: none; }
  .tb { font-size: 11px; padding: 0 2px; }
  .grpttl { flex-wrap: wrap; }
}
@media (max-height: 510px) {
  .wrap { overflow: auto; }
  .body { min-height: 270px; }
  .recst, .ctxhint { font-size: 10px; }
}
`

// Only built-in translations and static icons enter the template. Draft content goes through DOM properties.
export function renderFeedback(root: HTMLElement, t: Labels) {
  root.innerHTML = `<style>${css}</style>
    <dialog aria-label="${t.title}">
      <div class="wrap">
        <div class="rest"><span class="restt"></span><button class="restx">${t.restart}</button></div>
        <div class="head">
          <span class="title">${t.title}</span>
          <select class="type" aria-label="${t.type}">
            <option value="bug">🐞 ${t.bug}</option><option value="feature">💡 ${t.feature}</option>
            <option value="fix">✏️ ${t.fix}</option><option value="text">📝 ${t.text}</option>
          </select>
          <span class="target"></span><span class="ver"></span><a class="upd" target="_blank" rel="noopener"></a>
          <span class="ctxhint"></span><span class="recst"></span>
          <button class="kbtn" title="${t.help} · ?">?</button><button class="x" title="${t.collapse} · Esc">✕</button>
        </div>
        <div class="kpop" hidden></div>
        <div class="body">
          <aside class="rail">
            <div class="railscroll">
              <div class="grp">
                <div class="grpttl">${t.tools} <span class="grpkey tkeys"></span>
                  <select class="layout" aria-label="${t.layout}"><option value="gamer">${t.gamer}</option><option value="designer">${t.designer}</option></select>
                </div>
                <nav class="tools" aria-label="${t.tools}">
                  ${TOOL_ORDER.map(tool => `<button class="tb tool" data-tool="${tool}" aria-label="${t[tool]}">${TOOL_ICONS[tool]}</button>`).join('')}
                  <button class="tb" data-act="undo" disabled>↩</button>
                  <button class="tb" data-act="redo" disabled>↪</button>
                  <button class="tb" data-act="clear" disabled>🗑</button>
                </nav>
              </div>
              <div class="grp">
                <span class="grpttl">${t.color} <span class="grpkey">(${colorKey} — ${t.next})</span></span>
                <div class="cbar" role="slider" aria-label="${t.color}"><span class="cknob"></span></div>
                <span class="grpttl">${t.width} <span class="grpkey wkeys"></span></span>
                <div class="wbar" role="slider" aria-label="${t.width}"><span class="wwedge"></span><span class="wknob"></span></div>
                <div class="wtags"><span>${t.thin}</span><span>${t.med}</span><span>${t.thick}</span></div>
              </div>
              <div class="grp">
                <button class="btn ghost rec">🔴 ${t.record}</button>
                <button class="btn ghost reshot">📸 ${t.retake}</button>
                <button class="btn ghost toed">⇗ ${t.openWindow}</button>
                <div class="clip">
                  <span class="clipq"></span><span class="clipst"></span>
                  <div class="clipbtns">
                    <button class="clipb2 pri" data-clip="edit">✂ ${t.edit}</button>
                    <button class="clipb2" data-clip="all">${t.all}</button>
                    <button class="clipb2" data-clip="none">${t.exclude}</button>
                    <button class="clipb2 vdrop">${t.dropVideo}</button>
                  </div>
                </div>
              </div>
              <div class="grp">
                <span class="grpttl">${t.frames} <span class="cnt"></span></span>
                <div class="two">
                  <button class="tb" data-add="file">📎 ${t.files}</button>
                  <button class="tb" data-add="shot">📷 ${t.addShot}</button>
                </div>
                <span class="khint">Ctrl+V — ${t.paste}</span>
                <div class="strip"></div>
              </div>
            </div>
            <footer class="railfoot">
              <output class="msg" aria-live="polite"></output>
              <button class="btn send primary">${t.send}</button>
              <button class="btn ghost danger discard">${t.discard}</button>
              <span class="khint"><b>Ctrl+Enter</b> ${t.send} · <b>Esc</b> ${t.collapse} · <b>?</b> ${t.help}</span>
            </footer>
          </aside>
          <main class="main">
            <div class="cvwrap">
              <canvas class="canvas" hidden tabindex="0"></canvas>
              <div class="noimg"><span><b>${t.noImage}</b>${t.paste}</span></div>
            </div>
            <div class="capwrap"><label for="caption">${t.caption}</label><input id="caption" class="capin" maxlength="2000" type="text" /></div>
            <textarea class="note" maxlength="5000" aria-label="${t.note}" placeholder="${t.note}"></textarea>
          </main>
        </div>
        <div class="ed">
          <div class="edttl">✂ ${t.edit}</div>
          <div class="edstage"></div>
          <div class="edbar">
            <button class="edplay">▶</button>
            <span class="edt edcur"></span>
            <span class="edtrack"><span class="edsel"></span><input type="range" class="edseek" min="0" max="1000" value="0" /></span>
            <span class="edt edtot"></span>
          </div>
          <div class="edbar">
            <button class="edmark" data-ed="in">[ ${t.start}</button>
            <button class="edmark" data-ed="out">${t.end} ]</button>
            <button class="edmark" data-ed="preview">▶ ${t.preview}</button>
            <button class="edmark" data-ed="reset">${t.reset}</button>
            <span class="edsum"></span>
          </div>
          <div class="edfoot">
            <button class="btn ghost" data-ed="cancel">← ${t.back}</button>
            <button class="btn ghost" data-ed="drop">${t.exclude}</button>
            <button class="btn" data-ed="save">${t.attach}</button>
          </div>
        </div>
      </div>
      <div class="tmark"></div><div class="tcur" data-tool="rect"></div>
      <div class="tin">
        <input type="text" placeholder="${t.text}…" />
        <div class="tinrow">
          <span class="tinsz">
            <button data-tsz="thin">S</button>
            <button data-tsz="med" class="on">M</button>
            <button data-tsz="thick">L</button>
          </span>
          <span class="tinhint"><b>↵</b> ${t.place} · <b>Esc</b> ${t.cancel}</span>
        </div>
      </div>
      <div class="drop">${t.paste}</div>
      <input class="filein" type="file" accept="image/*" multiple hidden />
    </dialog>`
  return <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!
}

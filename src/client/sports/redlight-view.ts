import type { FbFrame, FbInput } from "../../shared/football/types";
import { RL_HALF_W, RL_LEN, RL_MEMES, RL_SONG, RL_TURN_MS, type RlFrame, type RlRunner, type RlState } from "../../shared/redlight";
import type { GameState } from "../../shared/types";
import { RedlightAudio } from "./redlight/audio";
import { drawDoll, drawPalm, drawWall } from "./redlight/art";
import "./redlight/redlight.css";
import type { SportView, SportViewOpts } from "./view";

/** «وقف يا بط!»: a 2D field (canvas) with every contestant, the giant duck doll at the far end, the HUD and the run
 *  button.
 *  - "screen": the projector / big screen. The whole field.
 *  - "personal": a phone. The camera follows your duck; the run button when you play.
 *  - controllerOnly: a phone next to a big screen. No field: the run button, the light, your status. */

const ar = (n: number) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[+d]);
/** vertical squash of the field (a flat top-down field reads as seen from a bit above). The big screen shows the
 *  whole field at once, so it uses more of its height (less squash) and draws the ducks bigger */
let TILT = 0.62;
/** how tall a duck stands (world units) */
let DUCK_H = 3.4;
/** the doll stands here (world units) and is this tall */
const DOLL_X = RL_LEN + 10;
let DOLL_H = 15;
/** the world shown on the big screen: x range and y range (screen units above / below the field centre) */
const VIEW_X0 = -7;
const VIEW_X1 = RL_LEN + 19;
let VIEW_TOP = 0;
let VIEW_BOTTOM = 0;
function setLook(screen: boolean) {
  TILT = screen ? 0.95 : 0.62;
  DUCK_H = screen ? 5.4 : 3.4;
  DOLL_H = screen ? 19 : 15;
  VIEW_TOP = -(RL_HALF_W + 2) * TILT - (screen ? 8 : 10);
  VIEW_BOTTOM = (RL_HALF_W + 2) * TILT + 2;
}
/** how far behind the server the playback runs (ms): two frames, smooth over a bit of jitter */
const DELAY = 130;

interface Pos {
  x: number;
  y: number;
  run: boolean;
}

export function createRedlightView(root: HTMLElement, opts: SportViewOpts): SportView {
  const serverNow = opts.serverNow ?? (() => Date.now());
  const pad = !!opts.controllerOnly;
  setLook(opts.mode === "screen");
  const wrap = document.createElement("div");
  wrap.className = `rl-root ${pad ? "pad" : opts.mode}`;
  wrap.innerHTML = `
    ${pad ? "" : `<canvas class="rl-cv"></canvas>`}
    <div class="rl-hud">
      <div class="rl-top"><b class="rl-clock"></b><span class="rl-left"></span><span class="rl-pot"></span></div>
      <div class="rl-light"></div>
      <div class="rl-feed"></div>
      <div class="rl-me"></div>
      <div class="rl-over hidden"></div>
    </div>
    <button type="button" class="rl-run hidden"><span>اركض</span><small>اضغط مطوّل</small></button>`;
  root.appendChild(wrap);
  const cv = wrap.querySelector<HTMLCanvasElement>(".rl-cv");
  const ctx = cv?.getContext("2d") ?? null;
  const $ = <T extends HTMLElement>(sel: string) => wrap.querySelector<T>(sel)!;
  const runBtn = $<HTMLButtonElement>(".rl-run");
  const audio = new RedlightAudio(opts.sound && !pad);

  let st: RlState | undefined;
  let phase = "";
  let players: GameState["players"] = [];
  let dead = false;
  const frames: RlFrame[] = [];
  const sprites = new Map<string, HTMLImageElement>();
  const sprite = (char: string) => {
    let im = sprites.get(char);
    if (!im) {
      im = new Image();
      im.src = `assets/football/${char}-blue.png`;
      sprites.set(char, im);
    }
    return im;
  };
  /** effects: feathers flying off a caught duck, the doll's look landing on it */
  const fx: { kind: "feathers" | "beam"; x: number; y: number; at: number }[] = [];
  const seenOut = new Set<string>();
  const seenDone = new Set<string>();
  let lastLight = "";
  let shakeUntil = 0;

  const me = () => opts.me();
  const myRunner = () => st?.runners.find((r) => r.pid && r.pid === me());

  // ---------------------------------------------------------------- positions (interpolated playback)
  function sample(): Map<string, Pos> {
    const out = new Map<string, Pos>();
    if (!st) return out;
    const T = serverNow() - DELAY;
    let a: RlFrame | undefined;
    let b: RlFrame | undefined;
    for (let i = frames.length - 1; i >= 0; i--) {
      if (frames[i].t <= T) {
        a = frames[i];
        b = frames[i + 1];
        break;
      }
    }
    if (!a) a = frames[0];
    const k = a && b ? Math.max(0, Math.min(1, (T - a.t) / Math.max(1, b.t - a.t))) : 0;
    for (const r of st.runners) {
      const o = st.out[r.id];
      if (o && (!a || a.t >= o.at)) {
        out.set(r.id, { x: o.x, y: r.y, run: false });
        continue;
      }
      const pa = a?.r[r.id];
      const pb = b?.r[r.id];
      if (!pa) out.set(r.id, { x: 0, y: r.y, run: false });
      else if (!pb) out.set(r.id, { x: pa[0], y: pa[1], run: !!pa[2] });
      else out.set(r.id, { x: pa[0] + (pb[0] - pa[0]) * k, y: pa[1] + (pb[1] - pa[1]) * k, run: !!(k < 0.5 ? pa[2] : pb[2]) });
    }
    return out;
  }

  // ---------------------------------------------------------------- drawing
  let W = 0;
  let H = 0;
  let dpr = 1;
  const size = () => {
    if (!cv) return;
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    const r = wrap.getBoundingClientRect();
    const k = w ? r.width / w : 1;
    dpr = Math.max(0.5, Math.min(2, (window.devicePixelRatio || 1) * k));
    W = Math.max(2, w);
    H = Math.max(2, h);
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
  };
  const ro = new ResizeObserver(size);
  ro.observe(wrap);
  size();

  let camX = (VIEW_X0 + VIEW_X1) / 2;
  function camera(pos: Map<string, Pos>) {
    // the big screen: the whole field. A phone: closer, following your duck (or the pack when you're out)
    const fitW = W / (VIEW_X1 - VIEW_X0);
    const fitH = (H * 0.86) / (VIEW_BOTTOM - VIEW_TOP);
    if (opts.mode === "screen") {
      const s = Math.min(fitW, fitH);
      return { s, cx: (VIEW_X0 + VIEW_X1) / 2, cy: (VIEW_TOP + VIEW_BOTTOM) / 2 };
    }
    const s = Math.max(fitW, Math.min(fitH, W / 21));
    const mine = myRunner();
    let want: number;
    const p = mine ? pos.get(mine.id) : undefined;
    if (p && st && !st.out[mine!.id]) want = p.x + 7;
    else {
      const live = st?.runners.filter((r) => !st!.out[r.id]).map((r) => pos.get(r.id)?.x ?? 0) ?? [];
      want = live.length ? live.reduce((a, b) => a + b, 0) / live.length + 6 : RL_LEN / 2;
    }
    const half = W / 2 / s;
    want = Math.max(VIEW_X0 + half, Math.min(VIEW_X1 - half, want));
    camX += (want - camX) * 0.12;
    if (half * 2 >= VIEW_X1 - VIEW_X0) camX = (VIEW_X0 + VIEW_X1) / 2;
    return { s, cx: camX, cy: (VIEW_TOP + VIEW_BOTTOM) / 2 };
  }

  function draw() {
    if (!ctx || !cv || !st) return;
    const now = serverNow();
    const pos = sample();
    const cam = camera(pos);
    const s = cam.s;
    const shake = now < shakeUntil ? (Math.random() - 0.5) * 6 : 0;
    const X = (x: number) => W / 2 + (x - cam.cx) * s + shake;
    const Y = (y: number) => H / 2 + (y * TILT - cam.cy) * s;
    const Yr = (sy: number) => H / 2 + (sy - cam.cy) * s; // already in screen units
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // sky behind everything, the painted wall at the far side, the sand field
    ctx.fillStyle = "#ffe2b8";
    ctx.fillRect(0, 0, W, H);
    const fieldTop = Y(-RL_HALF_W - 2);
    const fieldBottom = Y(RL_HALF_W + 2);
    drawWall(ctx, X(VIEW_X0 - 30), Yr(VIEW_TOP - 2), X(VIEW_X1 + 30) - X(VIEW_X0 - 30), fieldTop - Yr(VIEW_TOP - 2), s, now);
    const grad = ctx.createLinearGradient(0, fieldTop, 0, Math.max(fieldBottom, H));
    grad.addColorStop(0, "#f3cf8e");
    grad.addColorStop(1, "#e7b56c");
    ctx.fillStyle = grad;
    ctx.fillRect(0, fieldTop, W, H - fieldTop);
    // lane chalk, start and finish
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = Math.max(1, s * 0.08);
    for (let x = 0; x <= RL_LEN; x += 8) {
      ctx.beginPath();
      ctx.moveTo(X(x), fieldTop);
      ctx.lineTo(X(x), fieldBottom);
      ctx.stroke();
    }
    line(ctx, X(0), fieldTop, fieldBottom, "#ffffff", s * 0.35);
    // the finish: a red-and-white chequered strip
    const fw = s * 1.2;
    const rows = 14;
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (i + j) % 2 ? "#e8493d" : "#ffffff";
        ctx.fillRect(X(RL_LEN) + j * (fw / 2), fieldTop + (i * (fieldBottom - fieldTop)) / rows, fw / 2, (fieldBottom - fieldTop) / rows + 1);
      }
    }
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.font = `900 ${Math.max(10, s * 1.6)}px "Noto Kufi Arabic", Tahoma, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText("البداية", X(-3.2), fieldBottom - s * 0.6);
    ctx.fillText("النهاية", X(RL_LEN + 3.6), fieldBottom - s * 0.6);

    // the doll (watching = front), with the palm behind it
    drawPalm(ctx, X(DOLL_X + 5), Y(-8), s, now);
    const facing = dollFacing(now);
    const watching = st.light === "red" && st.stage === "play";
    drawDoll(ctx, X(DOLL_X), Y(0), s * DOLL_H, facing, watching, now);
    // the doll's look on a caught duck
    for (const e of fx) {
      if (e.kind !== "beam") continue;
      const age = (now - e.at) / 500;
      if (age > 1) continue;
      ctx.strokeStyle = `rgba(255,40,60,${0.8 * (1 - age)})`;
      ctx.lineWidth = Math.max(2, s * 0.25);
      ctx.beginPath();
      ctx.moveTo(X(DOLL_X) - s * 0.9, Y(0) - s * DOLL_H * 0.74);
      ctx.lineTo(X(e.x), Y(e.y) - s * DUCK_H * 0.5);
      ctx.stroke();
    }

    // the ducks, back to front
    const mine = myRunner();
    const order = [...st.runners].sort((a, b) => (pos.get(a.id)?.y ?? a.y) - (pos.get(b.id)?.y ?? b.y));
    for (const r of order) {
      const p = pos.get(r.id);
      if (!p) continue;
      drawDuck(r, p, X(p.x), Y(p.y), s, now, r === mine);
    }
    // feathers
    for (const e of fx) {
      if (e.kind !== "feathers") continue;
      const age = (now - e.at) / 1200;
      if (age > 1) continue;
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + e.at;
        const d = age * s * (2 + (i % 3));
        ctx.fillStyle = `rgba(255,255,255,${1 - age})`;
        ctx.beginPath();
        ctx.ellipse(X(e.x) + Math.cos(a) * d, Y(e.y) - s * DUCK_H * 0.5 + Math.sin(a) * d - age * s * 2, s * 0.35, s * 0.14, a, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    while (fx.length && now - fx[0].at > 2000) fx.shift();
  }

  function line(c: CanvasRenderingContext2D, x: number, y0: number, y1: number, color: string, w: number) {
    c.strokeStyle = color;
    c.lineWidth = Math.max(2, w);
    c.beginPath();
    c.moveTo(x, y0);
    c.lineTo(x, y1);
    c.stroke();
  }

  /** 0 = its back to the field (singing), 1 = facing the field (watching); turning in between */
  function dollFacing(now: number) {
    if (!st || st.stage === "intro") return 0;
    if (st.stage === "over") return 1;
    if (st.light === "green") return Math.max(0, 1 - (now - st.lightAt) / 300);
    if (st.light === "turning") return Math.min(1, (now - st.lightAt) / RL_TURN_MS);
    return 1;
  }

  function drawDuck(r: RlRunner, p: Pos, sx: number, sy: number, s: number, now: number, mine: boolean) {
    if (!ctx || !st) return;
    const im = sprite(r.char);
    const h = s * DUCK_H;
    const w = (h * 64) / 72;
    const out = st.out[r.id];
    const done = st.done[r.id];
    // shadow
    ctx.fillStyle = "rgba(60,30,0,0.22)";
    ctx.beginPath();
    ctx.ellipse(sx, sy, w * 0.32, w * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    if (im.complete && im.naturalWidth) {
      const frame = out ? 0 : p.run ? 1 + (Math.floor(now / 90 + r.num) % 4) : 0;
      ctx.save();
      ctx.translate(sx, sy);
      if (out) {
        // caught: lies down, greyed
        ctx.rotate(-Math.PI / 2);
        ctx.globalAlpha = 0.55;
        ctx.translate(h * 0.15, w * 0.15);
      } else if (done) {
        // made it: a happy hop, a few steps past the line (spread out so they don't pile up on it)
        const since = Math.min(1, (now - done) / 900);
        ctx.translate(since * s * (2.5 + (r.num % 5) * 1.3), -Math.abs(Math.sin(now / 160 + r.num)) * s * 0.6);
      }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(im, frame * 64, 0, 64, 72, -w / 2, -h, w, h);
      ctx.restore();
    }
    // name (people) or contestant number above the head; you get an arrow
    const label = r.pid ? r.name : ar(r.num).padStart(3, "٠");
    const u = (s * DUCK_H) / 3.4; // label sizes follow the duck size
    ctx.font = `800 ${Math.max(9, u * (mine ? 0.95 : 0.75))}px "Noto Kufi Arabic", Tahoma, sans-serif`;
    ctx.textAlign = "center";
    ctx.lineWidth = Math.max(2, u * 0.18);
    ctx.strokeStyle = "rgba(27,20,64,0.85)";
    ctx.fillStyle = out ? "#c9c3d9" : mine ? "#ffd23f" : r.pid ? "#ffffff" : "#e6f6ff";
    const ly = sy - h - u * 0.25;
    if (!out || mine) {
      ctx.strokeText(label, sx, ly);
      ctx.fillText(label, sx, ly);
    }
    if (mine && !out) {
      ctx.fillStyle = "#ffd23f";
      ctx.beginPath();
      const ay = ly - u * 1.4 - Math.abs(Math.sin(now / 200)) * u * 0.4;
      ctx.moveTo(sx - u * 0.6, ay);
      ctx.lineTo(sx + u * 0.6, ay);
      ctx.lineTo(sx, ay + u * 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // a caught duck says something for a moment
    if (out && now - out.at < 2600) {
      const txt = RL_MEMES[out.meme] ?? "";
      ctx.font = `800 ${Math.max(10, u * 0.85)}px "Noto Kufi Arabic", Tahoma, sans-serif`;
      const tw = ctx.measureText(txt).width + u * 1.2;
      const bx = sx;
      const by = sy - h * 0.9;
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#1b1440";
      ctx.lineWidth = Math.max(1.5, u * 0.1);
      roundRect(ctx, bx - tw / 2, by - u * 1.5, tw, u * 1.4, u * 0.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#1b1440";
      ctx.fillText(txt, bx, by - u * 0.5);
    }
  }

  function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  // ---------------------------------------------------------------- HUD
  const nameOf = (id: string) => {
    const r = st?.runners.find((x) => x.id === id);
    return r ? (r.pid ? r.name : r.name) : "";
  };
  function hud() {
    if (!st) return;
    const now = serverNow();
    const total = st.runners.length;
    const left = total - Object.keys(st.out).length;
    $(".rl-left").textContent = `باقي ${ar(left)} من ${ar(total)}`;
    $(".rl-pot").textContent = `🐷 ${ar(st.pot)}`;
    const sec = st.stage === "play" ? Math.max(0, Math.ceil((st.endsAt - now) / 1000)) : 0;
    $(".rl-clock").textContent = st.stage === "intro" ? "استعد" : `${ar(Math.floor(sec / 60))}:${ar(sec % 60).padStart(2, "٠")}`;
    $(".rl-clock").classList.toggle("hurry", st.stage === "play" && sec <= 10);
    const light = $(".rl-light");
    const lit = st.stage !== "play" ? "" : st.light;
    light.className = `rl-light ${lit}`;
    if (lit === "green") {
      const k = Math.min(1, (now - st.lightAt) / Math.max(1, st.lightUntil - st.lightAt));
      const n = Math.ceil(RL_SONG.length * k);
      light.innerHTML = `<span>🎵 ${RL_SONG.slice(0, n)}</span>`;
    } else if (lit === "turning") light.innerHTML = `<span>تلف!</span>`;
    else if (lit === "red") light.innerHTML = `<span>وقّف!</span>`;
    else light.innerHTML = st.stage === "intro" ? `<span>اركض لما تغني · وقّف لما تطالعك</span>` : "";
    // me
    const mine = myRunner();
    const meEl = $(".rl-me");
    if (mine) {
      const o = st.out[mine.id];
      const d = st.done[mine.id];
      const p = sample().get(mine.id);
      const pct = Math.round(((d ? RL_LEN : (p?.x ?? 0)) / RL_LEN) * 100);
      meEl.className = `rl-me ${o ? "out" : d ? "done" : ""}`;
      meEl.innerHTML = o
        ? `<b>طحت! 😵</b><span>${RL_MEMES[o.meme] ?? ""}${o.why === "time" ? " · خلص الوقت" : ""}</span>`
        : d
          ? `<b>نجوت! 🎉</b><span>وصلت خط النهاية</span>`
          : `<b>${ar(pct)}٪</b><i class="bar"><i style="width:${pct}%"></i></i>`;
      runBtn.disabled = !!o || !!d || st.stage !== "play";
      runBtn.classList.toggle("go", st.stage === "play" && st.light === "green");
      runBtn.classList.toggle("stop", st.stage === "play" && st.light !== "green");
    } else meEl.className = "rl-me hidden";
    // the end: who survived
    const over = $(".rl-over");
    if (st.stage === "over" && pad) {
      const alive = st.runners.filter((r) => st!.done[r.id]);
      over.classList.remove("hidden");
      over.innerHTML = `<h2>${alive.length ? `نجوا ${ar(alive.length)} من ${ar(total)}` : "ولا أحد نجا!"}</h2>
        <p>${alive.slice(0, 8).map((r) => r.pid ? `<b>${esc(r.name)}</b>` : esc(r.name)).join(" · ")}${alive.length > 8 ? " …" : ""}</p>
        <p class="pot">🐷 الحصالة: ${ar(st.pot)}</p>`;
    } else over.classList.add("hidden");
  }
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

  /** new outs and finishers since the last state: effects, sounds, the feed */
  function events() {
    if (!st) return;
    const now = serverNow();
    const feed = $(".rl-feed");
    const pos = sample();
    for (const [id, o] of Object.entries(st.out)) {
      if (seenOut.has(id)) continue;
      seenOut.add(id);
      if (now - o.at > 4000) continue; // joined late: no fireworks for old news
      const r = st.runners.find((x) => x.id === id);
      const y = r?.y ?? pos.get(id)?.y ?? 0;
      fx.push({ kind: "beam", x: o.x, y, at: now }, { kind: "feathers", x: o.x, y, at: now });
      shakeUntil = now + 220;
      audio.caught(o.why === "time");
      const el = document.createElement("div");
      el.className = `rl-f${r?.pid === me() ? " me" : ""}`;
      el.innerHTML = `<b>${esc(nameOf(id))}</b> ${esc(RL_MEMES[o.meme] ?? "")}`;
      feed.prepend(el);
      while (feed.children.length > 4) feed.lastElementChild?.remove();
      setTimeout(() => el.classList.add("gone"), 3200);
      if (r?.pid === me()) navigator.vibrate?.(300);
    }
    for (const [id, t] of Object.entries(st.done)) {
      if (seenDone.has(id)) continue;
      seenDone.add(id);
      if (now - t < 4000) audio.safe(st.runners.find((x) => x.id === id)?.pid === me());
    }
    const key = `${st.stage}:${st.light}:${st.lightAt}`;
    if (key !== lastLight) {
      lastLight = key;
      if (st.stage === "play" && st.light === "green") audio.sing(Math.max(800, st.lightUntil - now));
      else if (st.stage === "play" && st.light === "turning") audio.turn();
      else if (st.stage === "over") audio.end(Object.keys(st.done).length > 0);
      if (st.light !== "green") audio.hush();
    }
  }

  // ---------------------------------------------------------------- loop
  let raf = 0;
  let paused = false;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    if (!st) return;
    draw();
    hud();
  };
  raf = requestAnimationFrame(loop);
  function setPaused(on: boolean) {
    if (on === paused) return;
    paused = on;
    if (on) {
      cancelAnimationFrame(raf);
      audio.hush();
    } else raf = requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------- the run button (and keys on a computer)
  let send: ((i: FbInput) => void) | null = null;
  let held = false;
  let resend = 0;
  const push = () => send?.({ x: 0, y: 0, a: held, b: false });
  const hold = (on: boolean) => {
    if (on === held) return;
    held = on;
    runBtn.classList.toggle("held", on);
    if (on) navigator.vibrate?.(15);
    push();
    clearInterval(resend);
    // while held the phone keeps saying so (a lost "let go" can't leave a duck running)
    if (on) resend = window.setInterval(push, 200);
  };
  runBtn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    audio.unlock();
    runBtn.setPointerCapture?.(e.pointerId);
    hold(true);
  });
  const up = () => hold(false);
  runBtn.addEventListener("pointerup", up);
  runBtn.addEventListener("pointercancel", up);
  runBtn.addEventListener("lostpointercapture", up);
  runBtn.addEventListener("contextmenu", (e) => e.preventDefault());
  const KEYS = new Set([" ", "ArrowRight", "ArrowUp", "d", "w", "Enter"]);
  const kd = (e: KeyboardEvent) => {
    if (!send || !KEYS.has(e.key) || e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    audio.unlock();
    hold(true);
  };
  const ku = (e: KeyboardEvent) => KEYS.has(e.key) && hold(false);
  addEventListener("keydown", kd);
  addEventListener("keyup", ku);
  addEventListener("blur", up);
  wrap.addEventListener("pointerdown", () => audio.unlock());

  return {
    render(s: GameState) {
      phase = s.phase;
      players = s.players;
      void players;
      st = s.redlight;
      setPaused(phase === "lobby" || phase === "end");
      if (!st) return;
      if (st.stage === "intro") {
        // a new game: forget the last one
        if (seenOut.size || seenDone.size) {
          seenOut.clear();
          seenDone.clear();
          frames.length = 0;
          $(".rl-feed").innerHTML = "";
        }
      }
      events();
      if (paused) hud();
    },
    anim() {},
    setInput() {},
    fbFrame(f: FbFrame | RlFrame) {
      if (!("sv" in f)) return;
      frames.push(f);
      if (frames.length > 40) frames.splice(0, frames.length - 40);
    },
    setControl(cb: ((input: FbInput) => void) | null) {
      send = cb;
      runBtn.classList.toggle("hidden", !cb);
      if (!cb) hold(false);
    },
    destroy() {
      dead = true;
      void dead;
      cancelAnimationFrame(raf);
      clearInterval(resend);
      ro.disconnect();
      removeEventListener("keydown", kd);
      removeEventListener("keyup", ku);
      removeEventListener("blur", up);
      audio.destroy();
      wrap.remove();
    },
  };
}

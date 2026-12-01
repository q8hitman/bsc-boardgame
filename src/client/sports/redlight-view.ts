import * as THREE from "three";
import type { FbFrame, FbInput } from "../../shared/football/types";
import {
  HALL_ROOM_R, HALL_ROOMS, HALL_WALL, HALL_X, hallRoom, ringRadius, RL_HALF_W, RL_LEN, RL_TURN_MS, SHOW_NAMES, SHOW_ORDER,
  type RlFrame, type RlState,
} from "../../shared/redlight";
import type { GameState } from "../../shared/types";
import { buildArena } from "./redlight/arena3d";
import { buildHall } from "./redlight/hall3d";
import { RedlightAudio } from "./redlight/audio";
import { ShowControls } from "./redlight/controls";
import { makeDoll } from "./redlight/doll3d";
import type { ClubDuck } from "./show/character";
import { makeClubDuck } from "./show/character";
import { makeSpriteDuck } from "./show/spriteduck";
import { makeVoxelDuck } from "./show/voxduck";

/** the look: HD-2D by default (the club's pixel-art ducks standing in the 3D world, drawn a little low-res with
 *  hard pixels); ?px = the 3D ducks in the low-res pixel look; ?vox = the voxel ducks (kept as other options) */
const Q = new URLSearchParams(location.search);
const VOXEL = Q.has("vox");
const PIX3D = Q.has("px");
/** pixel 3D: how many pixels tall the picture is drawn (then scaled up to the screen) */
const PIXEL_ROWS = 260;
import "./redlight/redlight.css";
import type { SportView, SportViewOpts } from "./view";

/** «ضوء أحمر، ضوء أخضر» in 3D: the arena, every contestant, the giant duck doll, the HUD and the controls.
 *  - "screen": the projector / big screen. A broadcast camera over the field that follows the pack.
 *  - "personal": a phone. A chase camera behind your duck; the stick and buttons when you play.
 *  - controllerOnly: a phone next to a big screen. No 3D: the stick, the buttons, the light and your status. */

const ar = (n: number) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[+d]);
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** playback runs this far behind the server: two frames, smooth over a bit of jitter */
const DELAY = 130;
const DOLL_Z = RL_LEN + 10;

interface Pose {
  x: number;
  z: number;
  y: number;
  face: number;
  flags: number;
}

export function createRedlightView(root: HTMLElement, opts: SportViewOpts): SportView {
  const serverNow = opts.serverNow ?? (() => Date.now());
  const pad = !!opts.controllerOnly;
  const screen = opts.mode === "screen";
  const wrap = document.createElement("div");
  wrap.className = `rl-root ${pad ? "pad" : opts.mode}`;
  wrap.innerHTML = `
    ${pad ? "" : `<canvas class="rl-cv"></canvas><div class="rl-vig"></div>`}
    <div class="rl-hud">
      <div class="rl-top"><b class="rl-clock"></b><span class="rl-left"></span><span class="rl-pot"></span></div>
      <div class="rl-light"></div>
      <div class="rl-feed"></div>
      <div class="rl-me hidden"></div>
      <div class="rl-over hidden"></div>
    </div>`;
  root.appendChild(wrap);
  const $ = <T extends HTMLElement>(sel: string) => wrap.querySelector<T>(sel)!;
  const controls = new ShowControls(wrap, pad);
  const audio = new RedlightAudio(opts.sound && !pad);

  let st: RlState | undefined;
  let phase = "";
  const frames: RlFrame[] = [];
  const me = () => opts.me();
  const myRunner = () => st?.runners.find((r) => r.pid && r.pid === me());

  // ---------------------------------------------------------------- 3D
  const cv = wrap.querySelector<HTMLCanvasElement>(".rl-cv");
  let renderer: THREE.WebGLRenderer | null = null;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(screen ? 46 : 58, 1, 0.1, 400);
  let arena: ReturnType<typeof buildArena> | null = null;
  let hall: ReturnType<typeof buildHall> | null = null;
  /** in the hall (the later games of the show) rather than on the red light field */
  const inHall = () => st?.game === "mingle" || st?.game === "ring";
  const doll = makeDoll();
  doll.root.position.set(0, 0, DOLL_Z);
  doll.root.rotation.y = Math.PI; // its face looks back down the field
  if (cv) {
    try {
      renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: VOXEL, powerPreference: "high-performance" });
      if (!VOXEL) cv.style.imageRendering = "pixelated";
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      arena = buildArena(scene);
      hall = buildHall(scene);
      scene.add(doll.root);
    } catch {
      renderer = null;
    }
  }
  const ducks = new Map<string, ClubDuck>();
  const labels = new Map<string, THREE.Sprite>();
  let rosterKey = "";
  function syncRoster() {
    if (!st || pad) return;
    const key = st.runners.map((r) => r.id).join(",");
    if (key === rosterKey) return;
    rosterKey = key;
    for (const d of ducks.values()) {
      scene.remove(d.root);
      d.dispose();
    }
    ducks.clear();
    for (const l of labels.values()) scene.remove(l);
    labels.clear();
    for (const r of st.runners) {
      const d = VOXEL ? makeVoxelDuck(r.num, r.char) : PIX3D ? makeClubDuck(r.num, r.char) : makeSpriteDuck(r.num, r.char);
      d.root.position.set(r.x, 0, r.z);
      scene.add(d.root);
      ducks.set(r.id, d);
      // people get a name tag (the character's name). On your own phone your duck has none (it's right in front
      // of you, like Roblox); on the big screen yours is gold
      if (r.pid && !(r.pid === me() && !screen)) {
        const mine = r.pid === me();
        const l = textSprite(mine ? `${r.name} (انت)` : r.name, mine ? "#ffd23f" : "#ffffff");
        if (screen) l.scale.multiplyScalar(1.5);
        scene.add(l);
        labels.set(r.id, l);
      }
    }
  }

  // ---------------------------------------------------------------- effects: feathers, dust, the doll's look
  const fxGroup = new THREE.Group();
  scene.add(fxGroup);
  const featherGeo = new THREE.PlaneGeometry(0.22, 0.09);
  const featherMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true });
  const dustMat = new THREE.MeshBasicMaterial({ color: 0xf6dcae, transparent: true, depthWrite: false });
  const dustGeo = new THREE.SphereGeometry(0.25, 8, 6);
  const parts: { m: THREE.Mesh; v: THREE.Vector3; life: number; age: number; spin: number; grow: number }[] = [];
  function burst(at: THREE.Vector3, n: number, kind: "feathers" | "dust") {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(kind === "feathers" ? featherGeo : dustGeo, (kind === "feathers" ? featherMat : dustMat).clone());
      m.position.copy(at);
      const a = Math.random() * Math.PI * 2;
      const up = kind === "feathers" ? 2 + Math.random() * 3 : 0.4 + Math.random() * 0.6;
      const sp = kind === "feathers" ? 1.5 + Math.random() * 2.5 : 1 + Math.random() * 1.5;
      fxGroup.add(m);
      parts.push({ m, v: new THREE.Vector3(Math.cos(a) * sp, up, Math.sin(a) * sp), life: kind === "feathers" ? 1.4 : 0.6, age: 0, spin: (Math.random() - 0.5) * 12, grow: kind === "dust" ? 2.5 : 0 });
    }
  }
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xff2030, transparent: true, opacity: 0, depthWrite: false });
  const beams: { m: THREE.Mesh; age: number }[] = [];
  function beam(to: THREE.Vector3) {
    const from = doll.eyes();
    const len = from.distanceTo(to);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.16, len, 8, 1, true), beamMat.clone());
    m.position.copy(from).add(to).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    fxGroup.add(m);
    beams.push({ m, age: 0 });
  }

  // ---------------------------------------------------------------- positions (interpolated playback)
  function sample(): Map<string, Pose> {
    const out = new Map<string, Pose>();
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
      const pa = a?.r[r.id];
      const pb = b?.r[r.id];
      if (!pa) {
        out.set(r.id, { x: r.x, z: r.z, y: 0, face: 0, flags: 0 });
        continue;
      }
      if (!pb) {
        out.set(r.id, { x: pa[0], z: pa[1], y: pa[2], face: pa[3], flags: pa[4] });
        continue;
      }
      let df = pb[3] - pa[3];
      while (df > Math.PI) df -= Math.PI * 2;
      while (df < -Math.PI) df += Math.PI * 2;
      out.set(r.id, { x: pa[0] + (pb[0] - pa[0]) * k, z: pa[1] + (pb[1] - pa[1]) * k, y: pa[2] + (pb[2] - pa[2]) * k, face: pa[3] + df * k, flags: k < 0.5 ? pa[4] : pb[4] });
    }
    return out;
  }

  // ---------------------------------------------------------------- cameras
  const camPos = new THREE.Vector3(0, 14, -22);
  const camLook = new THREE.Vector3(0, 0, 20);
  let trauma = 0;
  /** the player's own camera, like Roblox: it orbits your duck. yaw: which way round (PI = behind, looking down the
   *  field), pitch: how far above (radians), dist: how far. A swipe on the screen turns it; the wheel zooms. */
  const orbit = { yaw: Math.PI, pitch: 0.28, dist: 6.2 };
  const orbitAt = new THREE.Vector3(0, 1.5, 0);
  let orbitReady = false;
  /** where "forward" is for the stick: the camera's view on the ground */
  const camForward = () => ({ x: -Math.sin(orbit.yaw), z: -Math.cos(orbit.yaw) });
  function aimCamera(pos: Map<string, Pose>, dt: number, now: number) {
    if (!st) return;
    const live = st.runners.filter((r) => !st!.out[r.id]);
    const avgZ = live.length ? live.reduce((s, r) => s + (pos.get(r.id)?.z ?? 0), 0) / live.length : RL_LEN / 2;
    let want: THREE.Vector3;
    let look: THREE.Vector3;
    const mine = myRunner();
    const mp = mine ? pos.get(mine.id) : undefined;
    const outAt = mine ? st.out[mine.id]?.at : undefined;
    if (st.stage === "intro" && !inHall() && now - st.lightAt < 2600) {
      // the intro: a slow move from the doll's side back over the crowd
      const k = Math.min(1, (now - st.lightAt) / 2600);
      const e = k * k * (3 - 2 * k);
      want = new THREE.Vector3(12 - e * 12, 9 + e * 4, DOLL_Z - 6 - e * (DOLL_Z + 10));
      look = new THREE.Vector3(0, 2, 0).lerp(new THREE.Vector3(0, 1, 14), e);
    } else if (!screen && mp && (!outAt || now - outAt < 1800)) {
      // your own camera: over the shoulder, orbiting your duck (it follows quickly, it turns only when you swipe)
      const ko = orbitReady ? 1 - Math.exp(-dt * 14) : 1;
      orbitAt.lerp(new THREE.Vector3(mp.x, 1.45 + mp.y * 0.6, mp.z), ko);
      const cp = Math.cos(orbit.pitch);
      const c = new THREE.Vector3(
        orbitAt.x + Math.sin(orbit.yaw) * cp * orbit.dist,
        orbitAt.y + Math.sin(orbit.pitch) * orbit.dist,
        orbitAt.z + Math.cos(orbit.yaw) * cp * orbit.dist,
      );
      // never behind a wall or under the floor
      if (inHall()) {
        const hx = c.x - HALL_X;
        const hd = Math.hypot(hx, c.z);
        if (hd > HALL_WALL) {
          c.x = HALL_X + (hx / hd) * HALL_WALL;
          c.z = (c.z / hd) * HALL_WALL;
        }
      } else {
        c.x = Math.max(-RL_HALF_W - 2.4, Math.min(RL_HALF_W + 2.4, c.x));
        c.z = Math.max(-8.4, Math.min(RL_LEN + 17.4, c.z));
      }
      c.y = Math.max(0.5, c.y);
      // from the intro (or the broadcast) glide in once, then stick to the duck
      const k2 = orbitReady ? 1 : 1 - Math.exp(-dt * 5);
      camPos.lerp(c, k2);
      camLook.lerp(orbitAt, k2);
      if (camPos.distanceTo(c) < 0.05) orbitReady = true;
      camera.position.copy(camPos);
      trauma = Math.max(0, trauma - Math.min(0.1, dt) * 1.6);
      const sh2 = trauma * trauma;
      camera.position.x += Math.sin(now / 37) * 0.25 * sh2;
      camera.position.y += Math.sin(now / 29) * 0.18 * sh2;
      camera.lookAt(camLook);
      return;
    } else {
      orbitReady = false;
      if (inHall()) {
        // the hall from high up on one side, slowly circling
        const a = now / 9000;
        want = new THREE.Vector3(HALL_X + Math.sin(a) * 14, screen ? 24 : 21, Math.cos(a) * 14);
        look = new THREE.Vector3(HALL_X, 0, 0);
      } else {
        // broadcast: high behind the pack, the doll in view
        const z = Math.max(-2, Math.min(RL_LEN - 10, avgZ));
        want = new THREE.Vector3(0, screen ? 15 : 13, z - (screen ? 15 : 12));
        look = new THREE.Vector3(0, 2.2, z + (screen ? 15 : 14));
      }
    }
    const k = 1 - Math.exp(-dt * 4);
    camPos.lerp(want, k);
    camLook.lerp(look, k);
    camera.position.copy(camPos);
    // shake: decaying trauma, smooth (sines), on the camera only
    trauma = Math.max(0, trauma - Math.min(0.1, dt) * 1.6);
    const sh = trauma * trauma;
    camera.position.x += Math.sin(now / 37) * 0.35 * sh;
    camera.position.y += Math.sin(now / 29) * 0.25 * sh;
    camera.lookAt(camLook);
  }

  // ---------------------------------------------------------------- per frame
  let W = 0;
  let H = 0;
  const size = () => {
    if (!renderer) return;
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    const r = wrap.getBoundingClientRect();
    const k = w ? r.width / w : 1;
    // the phone keeps its battery: DPR 1.5 at most there, 2 on the big screen
    const dpr = VOXEL ? Math.max(0.75, Math.min(screen ? 2 : 1.5, (window.devicePixelRatio || 1) * k)) : Math.min(1, (PIX3D ? PIXEL_ROWS : 420) * (screen ? 1.5 : 1) / Math.max(1, h));
    if (w === W && h === H && renderer.getPixelRatio() === dpr) return;
    W = Math.max(2, w);
    H = Math.max(2, h);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    // a tall phone sees a bit more round the duck
    camera.fov = screen ? 46 : W < H ? 72 : 62;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(size);
  ro.observe(wrap);

  const outSeen = new Map<string, number>(); // id -> client time it went out (for the launch)
  const doneSeen = new Set<string>();
  let lastLightKey = "";
  let clock = 0;
  let lastT = performance.now();
  function draw() {
    if (!st) return;
    const tNow = performance.now();
    // (the camera eases by real time, so a slow or throttled frame rate never leaves it behind)
    const rawDt = Math.max(0, (tNow - lastT) / 1000);
    const dt = Math.min(0.05, rawDt);
    lastT = tNow;
    clock += dt;
    const now = serverNow();
    const pos = sample();
    // the doll: back turned while singing, turning, watching with red eyes
    const f = st.stage === "intro" ? 0 : st.stage === "over" ? 1 : st.light === "green" ? Math.max(0, 1 - (now - st.lightAt) / 320) : st.light === "turning" ? Math.min(1, (now - st.lightAt) / RL_TURN_MS) : 1;
    const ease = f * f * (3 - 2 * f);
    doll.root.visible = !inHall();
    if (!inHall()) doll.setFacing(ease, clock, st.stage === "play" && st.light === "red");
    // ducks
    for (const r of st.runners) {
      const d = ducks.get(r.id);
      const p = pos.get(r.id);
      if (!d || !p) continue;
      const outT = outSeen.get(r.id);
      if (outT !== undefined) {
        d.launched((tNow - outT) / 1000);
        labels.get(r.id)?.position.set(0, -50, 0);
        continue;
      }
      const prev = d.root.position;
      const speed = Math.hypot(p.x - prev.x, p.z - prev.z) / Math.max(dt, 1e-3);
      d.root.position.set(p.x, 0, p.z);
      d.root.rotation.y = p.face;
      if (st.done[r.id] && !(p.flags & 1)) d.celebrate(clock + r.num, dt);
      else d.pose(clock, dt, Math.min(8, speed), p.flags, p.y);
      const l = labels.get(r.id);
      if (l) l.position.set(p.x, 2.65 + p.y, p.z);
    }
    // particles
    for (let i = parts.length - 1; i >= 0; i--) {
      const q = parts[i];
      q.age += dt;
      q.v.y -= (q.grow ? 0.5 : 6) * dt;
      q.m.position.addScaledVector(q.v, dt);
      q.m.rotation.x += q.spin * dt;
      q.m.rotation.z += q.spin * dt * 0.7;
      if (q.grow) q.m.scale.setScalar(1 + q.age * q.grow);
      (q.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - q.age / q.life);
      if (q.age > q.life) {
        fxGroup.remove(q.m);
        (q.m.material as THREE.Material).dispose();
        parts.splice(i, 1);
      }
    }
    for (let i = beams.length - 1; i >= 0; i--) {
      const b = beams[i];
      b.age += dt;
      (b.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.85 * (1 - b.age / 0.6));
      if (b.age > 0.6) {
        fxGroup.remove(b.m);
        b.m.geometry.dispose();
        (b.m.material as THREE.Material).dispose();
        beams.splice(i, 1);
      }
    }
    arena?.tick(clock);
    if (hall && inHall()) {
      // how many ducks stand on each room's pad (for the counters over the doors)
      const counts = Array(HALL_ROOMS).fill(0);
      for (const r of st.runners) {
        if (st.out[r.id]) continue;
        const p = pos.get(r.id);
        if (!p) continue;
        for (let i = 0; i < HALL_ROOMS; i++) {
          const c = hallRoom(i);
          if (Math.hypot(p.x - c.x, p.z - c.z) <= HALL_ROOM_R) counts[i]++;
        }
      }
      hall.tick(clock, dt, st, now, counts);
    }
    aimCamera(pos, rawDt, now);
    renderer?.render(scene, camera);
  }

  // ---------------------------------------------------------------- HUD
  function hud() {
    if (!st) return;
    const now = serverNow();
    const total = st.runners.length;
    const left = total - Object.keys(st.out).length;
    const game = st.game ?? "redlight";
    const step = st.step ?? 1;
    $(".rl-left").textContent = `${ar(step)}/${ar(SHOW_ORDER.length)} ${SHOW_NAMES[game]} · باقي ${ar(left)}`;
    $(".rl-pot").textContent = `🐷 ${ar(st.pot)}`;
    // the clock: the red light's time, the time to get into a room, the ring's time
    const until = st.game === "mingle" ? (st.mingle?.until ?? now) : st.game === "ring" ? (st.ring?.to ?? now) : st.endsAt;
    const sec = st.stage === "play" ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
    $(".rl-clock").textContent = st.stage === "intro" ? "استعد" : `${ar(Math.floor(sec / 60))}:${ar(sec % 60).padStart(2, "٠")}`;
    $(".rl-clock").classList.toggle("hurry", st.stage === "play" && sec <= 10);
    const lit = st.stage !== "play" ? "" : st.light;
    const light = $(".rl-light");
    const mg = st.mingle;
    if (game === "mingle") {
      // the music, then the number called (big), then the doors shut
      const secs = mg ? Math.max(0, Math.ceil((mg.until - now) / 1000)) : 0;
      light.className = `rl-light ${!mg || st.stage !== "play" ? "" : mg.phase === "spin" ? "green" : mg.phase === "call" ? "turning call" : "red"}`;
      light.innerHTML =
        st.stage === "intro" ? `<span>${SHOW_NAMES.mingle}</span>`
        : !mg || st.stage !== "play" ? ""
        : mg.phase === "spin" ? `<span>الدوامة تدور…</span>`
        : mg.phase === "call" ? `<span class="big">${ar(mg.call)}</span><span>غرفة فيها ${ar(mg.call)} · ${ar(secs)}</span>`
        : `<span>تسكّرت الأبواب</span>`;
      wrap.classList.toggle("watching", st.stage === "play" && mg?.phase === "call");
    } else if (game === "ring") {
      light.className = `rl-light ${st.stage === "play" ? "red" : ""}`;
      light.innerHTML = st.stage === "intro" ? `<span>${SHOW_NAMES.ring}</span>` : st.stage === "play" ? `<span>لا تطيح!</span>` : "";
      wrap.classList.toggle("watching", false);
    } else {
      light.className = `rl-light ${lit}`;
      if (lit === "green") light.innerHTML = `<span>ضوء أخضر</span>`;
      else if (lit === "turning") light.innerHTML = `<span>تلف…</span>`;
      else if (lit === "red") light.innerHTML = `<span>ضوء أحمر</span>`;
      else light.innerHTML = st.stage === "intro" ? `<span>الدز والمسكة مسموحين</span>` : "";
      wrap.classList.toggle("watching", st.stage === "play" && st.light !== "green");
    }
    const mine = myRunner();
    const meEl = $(".rl-me");
    if (mine) {
      const o = st.out[mine.id];
      const d = st.done[mine.id];
      const p = sample().get(mine.id);
      const pct = Math.max(0, Math.min(100, Math.round(((d ? RL_LEN : (p?.z ?? 0)) / RL_LEN) * 100)));
      const whyOut = { time: "خلص الوقت", moved: "تحرّكت وقت الضوء الأحمر", room: "ما دخلت غرفة بالعدد الصح", ring: "طحت برّا الحلبة" };
      meEl.className = `rl-me ${o ? "out" : d || st.stage === "between" ? "done" : ""}`;
      let mine2 = `<b>${ar(pct)}٪</b><i class="bar"><i style="width:${pct}%"></i></i>`;
      if (game === "mingle") mine2 = d ? `<b>نجيت</b><span>دخلت الغرفة</span>` : `<b>${mg?.phase === "call" ? "ادخل غرفة!" : "استعد"}</b>`;
      else if (game === "ring") mine2 = `<b>${st.ring ? `${ar(Math.round(ringRadius(st.ring, now)))} م` : "استعد"}</b><span>دزّهم برّا</span>`;
      else if (d) mine2 = `<b>نجيت</b><span>عدّيت خط النهاية</span>`;
      if (st.stage === "between" && !o) mine2 = `<b>نجيت</b><span>الجاية: ${st.between ? SHOW_NAMES[st.between.next] : ""}</span>`;
      meEl.innerHTML = o ? `<b>انطردت</b><span>${whyOut[o.why]}</span>` : mine2;
      controls.setEnabled(!o && st.stage !== "over");
    } else meEl.className = "rl-me hidden";
    const over = $(".rl-over");
    const alive = st.runners.filter((r) => !st!.out[r.id] && (inHall() || st!.stage === "between" || st!.done[r.id]));
    if (st.stage === "between" && st.between) {
      // the survivors' moment: who is still in, the pot, what comes next
      const secs = Math.max(0, Math.ceil((st.between.until - now) / 1000));
      over.classList.remove("hidden");
      over.innerHTML = `<h2>نجوا ${ar(alive.length)} من ${ar(total)}</h2><p class="pot">🐷 الحصالة: ${ar(st.pot)}</p><p class="next">اللعبة الجاية: <b>${SHOW_NAMES[st.between.next]}</b> بعد ${ar(secs)}</p><div class="alive">${alive.map((r) => `<span>${ar(r.num).padStart(3, "٠")}</span>`).join("")}</div>`;
    } else if (st.stage === "over" && (pad || inHall())) {
      over.classList.remove("hidden");
      const share = alive.length ? Math.floor(st.pot / alive.length) : 0;
      over.innerHTML = `<h2>${alive.length === 1 ? `الفايز: ${esc(alive[0].name)}` : alive.length ? `فازوا ${ar(alive.length)}` : "ولا أحد نجا!"}</h2><p class="pot">🐷 ${alive.length ? `كل فايز ياخذ ${ar(share)}` : `الحصالة: ${ar(st.pot)}`}</p>`;
    } else over.classList.add("hidden");
  }

  /** new outs, finishers and light changes since the last state: effects, sounds, the feed */
  function events() {
    if (!st) return;
    const now = serverNow();
    const pos = sample();
    const feed = $(".rl-feed");
    for (const [id, o] of Object.entries(st.out)) {
      if (outSeen.has(id)) continue;
      const fresh = now - o.at < 4000;
      outSeen.set(id, fresh ? performance.now() : performance.now() - 9000);
      if (!fresh) continue;
      const p = pos.get(id);
      const at = new THREE.Vector3(p?.x ?? 0, 1, p?.z ?? 0);
      if (!pad) {
        if (!inHall()) beam(at);
        burst(at, 16, "feathers");
      }
      const r = st.runners.find((x) => x.id === id);
      const mine = !!r?.pid && r.pid === me();
      trauma = Math.min(1, trauma + (mine ? 0.9 : screen ? 0.25 : 0.15));
      audio.caught(o.why === "time");
      const el = document.createElement("div");
      el.className = `rl-f${mine ? " me" : ""}`;
      el.innerHTML = `<small>${r ? ar(r.num).padStart(3, "٠") : ""}</small> <b>${esc(r?.name ?? "")}</b> ${o.why === "time" ? "ما لحق" : o.why === "ring" ? "طاح" : "انطرد"}`;
      feed.prepend(el);
      while (feed.children.length > 4) feed.lastElementChild?.remove();
      setTimeout(() => el.classList.add("gone"), 3200);
      if (mine) navigator.vibrate?.(300);
    }
    for (const [id, t] of Object.entries(st.done)) {
      if (doneSeen.has(id)) continue;
      doneSeen.add(id);
      if (now - t < 4000) audio.safe(st.runners.find((x) => x.id === id)?.pid === me());
    }
    const key = `${st.game}:${st.stage}:${st.light}:${st.lightAt}`;
    if (key !== lastLightKey) {
      lastLightKey = key;
      if (st.stage === "play" && st.light === "green") audio.sing(Math.max(800, st.lightUntil - now));
      else if (st.stage === "play" && st.light === "turning") {
        audio.turn();
        if (st.game === "mingle") navigator.vibrate?.(120);
      } else if (st.stage === "play" && st.light === "red" && !inHall()) navigator.vibrate?.(60);
      else if (st.stage === "over") audio.end(inHall() ? st.runners.some((r) => !st!.out[r.id]) : Object.keys(st.done).length > 0);
      if (st.light !== "green") audio.hush();
    }
  }

  /** frame events: pushes, grabs, jumps (sounds, dust, squash) */
  function frameEvents(f: RlFrame) {
    if (!f.e) return;
    const myId = myRunner()?.id;
    for (const e of f.e) {
      const [kind, a, b] = e as [string, string, string];
      const near = !screen && myId !== undefined && (a === myId || b === myId);
      if (kind === "push") {
        const d = ducks.get(b);
        d?.squash(0.35);
        if (d) burst(d.root.position.clone().add(new THREE.Vector3(0, 0.3, 0)), 5, "dust");
        audio.push(near || screen);
        if (b === myId) trauma = Math.min(1, trauma + 0.45);
      } else if (kind === "whiff") {
        if (a === myId) audio.whiff();
      } else if (kind === "grab") {
        if (near || screen) audio.grab();
      } else if (kind === "jump") {
        ducks.get(a)?.squash(0.2);
        if (a === myId) audio.jump();
      } else if (kind === "land") {
        ducks.get(a)?.squash(0.3);
      } else if (kind === "bump") {
        if (near) audio.bump();
      }
    }
  }

  /** resend the controls now (the camera turned while the stick was held) */
  let sendNow: (() => void) | null = null;

  // ---------------------------------------------------------------- loop
  let raf = 0;
  let paused = false;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    if (!st) return;
    size();
    if (!pad) draw();
    hud();
  };
  raf = requestAnimationFrame(loop);
  function setPaused(on: boolean) {
    if (on === paused) return;
    paused = on;
    if (on) {
      cancelAnimationFrame(raf);
      audio.hush();
    } else {
      lastT = performance.now();
      raf = requestAnimationFrame(loop);
    }
  }
  wrap.addEventListener("pointerdown", () => audio.unlock());
  if (cv && !screen) {
    let dragId: number | null = null;
    let lx = 0;
    let ly = 0;
    cv.style.touchAction = "none";
    cv.addEventListener("pointerdown", (e) => {
      if (dragId !== null) return;
      dragId = e.pointerId;
      lx = e.clientX;
      ly = e.clientY;
      cv.setPointerCapture?.(e.pointerId);
    });
    cv.addEventListener("pointermove", (e) => {
      if (e.pointerId !== dragId) return;
      const dx = e.clientX - lx;
      const dy = e.clientY - ly;
      lx = e.clientX;
      ly = e.clientY;
      // a full swipe across the screen turns about half way round
      orbit.yaw -= (dx / Math.max(300, W)) * Math.PI * 1.1;
      orbit.pitch = Math.max(0.05, Math.min(1.2, orbit.pitch + (dy / Math.max(300, H)) * 2));
      sendNow?.();
    });
    const end = (e: PointerEvent) => e.pointerId === dragId && (dragId = null);
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
    cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      orbit.dist = Math.max(3, Math.min(11, orbit.dist * (e.deltaY > 0 ? 1.1 : 0.9)));
    }, { passive: false });
    cv.addEventListener("contextmenu", (e) => e.preventDefault());
  }
  // (testing: a picture of the field right now, e.g. for the game's card on the home page)
  (window as unknown as { __rlShot?: () => string }).__rlShot = () => {
    renderer?.render(scene, camera);
    return cv?.toDataURL("image/jpeg", 0.86) ?? "";
  };
  addEventListener("keydown", audio.unlockKey);

  return {
    render(s: GameState) {
      phase = s.phase;
      const prev = st;
      st = s.redlight;
      setPaused(phase === "lobby" || phase === "end");
      // the podium and the lobby take the screen: nothing of the game left on top
      wrap.classList.toggle("gone", phase === "lobby" || phase === "end");
      if (!st) return;
      if (st.stage === "intro" && (prev?.stage !== "intro" || prev?.game !== st.game)) {
        // a new game: forget the last one
        outSeen.clear();
        doneSeen.clear();
        frames.length = 0;
        $(".rl-feed").innerHTML = "";
        rosterKey = "";
      }
      syncRoster();
      events();
      if (paused) hud();
    },
    anim() {},
    setInput() {},
    fbFrame(f: FbFrame | RlFrame) {
      if (!("sv" in f)) return;
      frames.push(f);
      if (frames.length > 40) frames.splice(0, frames.length - 40);
      frameEvents(f);
    },
    setControl(cb: ((input: FbInput) => void) | null) {
      // the stick is relative to the camera, like Roblox: up = where the camera looks, right = the screen's right
      const toWorld = (p: { x: number; y: number; push: boolean; grab: boolean; jump: boolean }): FbInput => {
        const f = screen ? { x: 0, z: 1 } : camForward();
        // the camera's right on the ground is forward x up = (-f.z, f.x)
        return { x: -f.z * p.x + f.x * p.y, y: f.x * p.x + f.z * p.y, a: p.push, b: p.grab, k: p.jump };
      };
      controls.set(cb ? (p) => cb(toWorld(p)) : null);
      // turning the camera while the stick is held changes where the duck goes: tell the server right away
      sendNow = cb ? () => controls.resend() : null;
    },
    destroy() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.destroy();
      audio.destroy();
      removeEventListener("keydown", audio.unlockKey);
      for (const d of ducks.values()) d.dispose();
      const gl = renderer?.getContext();
      renderer?.dispose();
      try {
        gl?.getExtension("WEBGL_lose_context")?.loseContext();
      } catch {
        /* gone */
      }
      wrap.remove();
    },
  };
}

/** a name tag that always faces the camera */
function textSprite(text: string, color: string) {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 64;
  const c = cv.getContext("2d")!;
  c.font = "800 34px 'Noto Kufi Arabic', Tahoma, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineWidth = 8;
  c.strokeStyle = "rgba(27,20,64,0.9)";
  c.strokeText(text, 128, 34);
  c.fillStyle = color;
  c.fillText(text, 128, 34);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(2.4, 0.6, 1);
  s.renderOrder = 10;
  return s;
}

import * as THREE from "three";

/** The survival show's contestants: chunky "bean" ducks in the show tracksuit (our own: teal with white side
 *  stripes, the contestant number big on the back and small on the chest), cel-shaded with a dark outline. Each
 *  club character keeps its own colour as a feather tuft and headband (picked from its sprite). Animated by hand
 *  (no rig): run cycle, push, grab, stunned wobble, jump squash, celebrate, and the launch when caught. */

const TRACK = 0x169e86;
const TRACK_DARK = 0x0f7563;
const YELLOW = 0xffd23f;
const ORANGE = 0xff8a1e;
const INK = 0x1b1440;

let gradient: THREE.DataTexture | null = null;
/** three tones: shadow, mid, light (crisp cel shading) */
export function toonRamp() {
  if (gradient) return gradient;
  const data = new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]);
  gradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.needsUpdate = true;
  return gradient;
}
export const toon = (color: number, map?: THREE.Texture) => new THREE.MeshToonMaterial({ color, map, gradientMap: toonRamp() });
const outlineMat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });

/** a copy of a mesh's shape, slightly bigger and drawn inside out in ink: the cartoon outline */
export function outline(mesh: THREE.Mesh, k = 1.06) {
  const o = new THREE.Mesh(mesh.geometry, outlineMat);
  o.scale.setScalar(k);
  mesh.add(o);
  return o;
}

/** the tracksuit texture: teal, white stripes down both sides, the number on the back (and small on the chest) */
function suitTexture(num: number) {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 128;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#169e86";
  c.fillRect(0, 0, 256, 128);
  // u runs round the body from the front (u 0) past the left side (0.25) to the back (0.5): stripes on the
  // sides, the number big on the back, small on the chest
  c.fillStyle = "#ffffff";
  for (const u of [64, 192]) c.fillRect(u - 5, 0, 10, 128);
  c.fillStyle = "#0f7563";
  c.fillRect(0, 108, 256, 20);
  const n = String(num).padStart(3, "0");
  c.fillStyle = "#ffffff";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = "900 40px Arial, sans-serif";
  c.fillText(n, 128, 62);
  c.font = "900 17px Arial, sans-serif";
  c.fillText(n, 230, 44);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** the colour that makes a club character recognisable (hair / hijab / cap): the most common strong colour in the
 *  top part of its idle frame that isn't duck yellow, bill orange or outline dark */
const accentCache = new Map<string, Promise<number>>();
export function accentOf(char: string): Promise<number> {
  let p = accentCache.get(char);
  if (p) return p;
  p = new Promise<number>((resolve) => {
    const im = new Image();
    im.onload = () => {
      try {
        const cv = document.createElement("canvas");
        cv.width = 64;
        cv.height = 30;
        const c = cv.getContext("2d", { willReadFrequently: true })!;
        c.drawImage(im, 0, 0, 64, 30, 0, 0, 64, 30);
        const d = c.getImageData(0, 0, 64, 30).data;
        const counts = new Map<number, number>();
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 200) continue;
          const col = new THREE.Color(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
          const hsl = { h: 0, s: 0, l: 0 };
          col.getHSL(hsl);
          if (hsl.l < 0.16 || hsl.l > 0.92) continue; // outline, highlights
          if (hsl.s > 0.45 && hsl.h > 0.08 && hsl.h < 0.17) continue; // duck yellow / orange bill
          const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        let best = -1;
        let bn = 0;
        for (const [k, n] of counts) if (n > bn) (best = k), (bn = n);
        if (best < 0 || bn < 6) return resolve(0xe8493d);
        const r = ((best >> 8) & 15) * 17;
        const g = ((best >> 4) & 15) * 17;
        const b = (best & 15) * 17;
        resolve((r << 16) | (g << 8) | b);
      } catch {
        resolve(0xe8493d);
      }
    };
    im.onerror = () => resolve(0xe8493d);
    im.src = `assets/football/${char}-blue.png`;
  });
  accentCache.set(char, p);
  return p;
}

export interface Duck3D {
  root: THREE.Group;
  /** pose this frame. t = seconds; speed m/s; flags from the frame (BF) */
  pose(t: number, dt: number, speed: number, flags: number, airY: number): void;
  /** a quick squash (landing, getting pushed) */
  squash(k: number): void;
  /** caught: thrown up and away, spinning (call every frame with the seconds since) */
  launched(since: number): void;
  /** made it: hop and wave */
  celebrate(t: number): void;
  setVisible(v: boolean): void;
  dispose(): void;
}

const geo = {
  body: new THREE.CapsuleGeometry(0.36, 0.42, 6, 14),
  head: new THREE.SphereGeometry(0.34, 20, 16),
  bill: new THREE.SphereGeometry(0.2, 14, 10),
  eye: new THREE.SphereGeometry(0.085, 12, 10),
  pupil: new THREE.SphereGeometry(0.045, 10, 8),
  arm: new THREE.CapsuleGeometry(0.075, 0.26, 4, 8),
  hand: new THREE.SphereGeometry(0.085, 10, 8),
  leg: new THREE.CapsuleGeometry(0.085, 0.16, 4, 8),
  foot: new THREE.SphereGeometry(0.12, 10, 8),
  tuft: new THREE.ConeGeometry(0.07, 0.22, 6),
  band: new THREE.TorusGeometry(0.285, 0.04, 8, 24),
};
const mats = {
  yellow: toon(YELLOW),
  orange: toon(ORANGE),
  white: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  black: new THREE.MeshBasicMaterial({ color: INK }),
  suitDark: toon(TRACK_DARK),
  suit: toon(TRACK),
};

export function makeDuck(num: number, char: string): Duck3D {
  const root = new THREE.Group();
  const rig = new THREE.Group(); // bob, lean, squash
  root.add(rig);
  const suitMat = toon(0xffffff, suitTexture(num));
  // body (tracksuit), turned so the number sits on the back (-z, away from where it faces)
  const body = new THREE.Mesh(geo.body, suitMat);
  body.position.y = 0.72;
  outline(body, 1.07);
  rig.add(body);
  // head
  const headPivot = new THREE.Group();
  headPivot.position.y = 1.32;
  rig.add(headPivot);
  const head = new THREE.Mesh(geo.head, mats.yellow);
  outline(head, 1.07);
  headPivot.add(head);
  const bill = new THREE.Mesh(geo.bill, mats.orange);
  bill.scale.set(1.15, 0.42, 1.1);
  bill.position.set(0, -0.06, 0.3);
  outline(bill, 1.12);
  headPivot.add(bill);
  for (const sd of [-1, 1]) {
    const eye = new THREE.Mesh(geo.eye, mats.white);
    eye.position.set(sd * 0.12, 0.06, 0.28);
    eye.scale.set(1.05, 1.3, 0.75);
    headPivot.add(eye);
    const pupil = new THREE.Mesh(geo.pupil, mats.black);
    pupil.position.set(sd * 0.12, 0.05, 0.345);
    headPivot.add(pupil);
  }
  // the character's colour: a headband and a little tuft of feathers
  const accent = toon(0xe8493d);
  void accentOf(char).then((c) => accent.color.setHex(c));
  const band = new THREE.Mesh(geo.band, accent);
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.2;
  headPivot.add(band);
  for (let i = -1; i <= 1; i++) {
    const tuft = new THREE.Mesh(geo.tuft, accent);
    tuft.position.set(i * 0.07, 0.4, -0.04);
    tuft.rotation.z = -i * 0.35;
    headPivot.add(tuft);
  }
  // arms: pivot at the shoulder
  const arms: THREE.Group[] = [];
  for (const sd of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(sd * 0.4, 0.98, 0);
    const arm = new THREE.Mesh(geo.arm, mats.suit);
    arm.position.y = -0.17;
    outline(arm, 1.15);
    const hand = new THREE.Mesh(geo.hand, mats.yellow);
    hand.position.y = -0.36;
    sh.add(arm, hand);
    rig.add(sh);
    arms.push(sh);
  }
  // legs: pivot at the hip, orange webbed feet
  const legs: THREE.Group[] = [];
  for (const sd of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(sd * 0.16, 0.34, 0);
    const leg = new THREE.Mesh(geo.leg, mats.suitDark);
    leg.position.y = -0.12;
    const foot = new THREE.Mesh(geo.foot, mats.orange);
    foot.scale.set(1, 0.4, 1.5);
    foot.position.set(0, -0.3, 0.06);
    outline(foot, 1.15);
    hip.add(leg, foot);
    rig.add(hip);
    legs.push(hip);
  }
  // a soft round shadow on the ground
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.5, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  root.add(shadow);

  let phase = 0;
  let sq = 0;
  return {
    root,
    pose(t, dt, speed, flags, airY) {
      const RUN = flags & 1;
      const STUN = flags & 2;
      const GRAB = flags & 4;
      const HELD = flags & 8;
      const PUSH = flags & 16;
      const AIR = flags & 32;
      phase += dt * (4 + speed * 2.2);
      const run = RUN ? Math.min(1, speed / 4) : 0;
      const sw = Math.sin(phase) * run;
      rig.position.y = airY + Math.abs(Math.sin(phase)) * 0.08 * run;
      rig.rotation.x = 0.18 * run + (PUSH ? 0.25 : 0);
      rig.rotation.z = STUN ? Math.sin(t * 22) * 0.25 : HELD ? Math.sin(t * 16) * 0.15 : 0;
      legs[0].rotation.x = AIR ? -0.6 : sw * 0.9;
      legs[1].rotation.x = AIR ? 0.3 : -sw * 0.9;
      if (PUSH) {
        // both arms shoved straight forward
        arms[0].rotation.set(-1.55, 0, 0.15);
        arms[1].rotation.set(-1.55, 0, -0.15);
      } else if (GRAB) {
        arms[0].rotation.set(-1.25, 0, 0.45);
        arms[1].rotation.set(-1.25, 0, -0.45);
      } else if (STUN || HELD) {
        arms[0].rotation.set(Math.sin(t * 18) * 0.6, 0, 1.2);
        arms[1].rotation.set(-Math.sin(t * 18) * 0.6, 0, -1.2);
      } else if (AIR) {
        arms[0].rotation.set(-0.3, 0, 1.6);
        arms[1].rotation.set(-0.3, 0, -1.6);
      } else {
        arms[0].rotation.set(-sw * 1.1, 0, 0.12);
        arms[1].rotation.set(sw * 1.1, 0, -0.12);
      }
      headPivot.rotation.z = Math.sin(phase * 0.5) * 0.06 * run;
      // squash and stretch, springing back
      sq += (0 - sq) * Math.min(1, dt * 10);
      const s = 1 + sq;
      rig.scale.set(1 + sq * 0.6, 1 / s, 1 + sq * 0.6);
      shadow.scale.setScalar(Math.max(0.4, 1 - airY * 0.25));
    },
    squash(k) {
      sq = Math.min(0.45, sq + k);
    },
    launched(since) {
      // up and back over the wall-ish, spinning, then gone
      const k = Math.min(1, since / 1.6);
      rig.position.y = since * 9 - since * since * 3.2;
      rig.rotation.x = -since * 9;
      rig.rotation.z = since * 4;
      rig.position.z = -since * 4;
      shadow.visible = k < 0.3;
      root.visible = since < 2.2;
    },
    celebrate(t) {
      rig.position.y = Math.abs(Math.sin(t * 7)) * 0.35;
      arms[0].rotation.set(0, 0, 2.6 + Math.sin(t * 14) * 0.3);
      arms[1].rotation.set(0, 0, -2.6 - Math.sin(t * 14) * 0.3);
      legs[0].rotation.x = legs[1].rotation.x = 0;
      rig.rotation.set(0, 0, 0);
    },
    setVisible(v) {
      root.visible = v;
    },
    dispose() {
      suitMat.map?.dispose();
      suitMat.dispose();
      accent.dispose();
      (shadow.material as THREE.Material).dispose();
      shadow.geometry.dispose();
    },
  };
}

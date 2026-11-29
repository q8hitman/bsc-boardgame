import * as THREE from "three";
import { styleOf } from "./character";
import type { ClubDuck } from "./character";

/** The survival show's contestants in voxel style (pixel art in 3D, like Crossy Road): a duck in the show
 *  tracksuit after the user's reference sheet (open teal jacket over a white tee, white stripes, sneakers, a tail),
 *  with each club character's hair / cap / bow in their colours. Each body part is one small mesh of cubes
 *  (hidden faces culled, colours per face, flat shading), animated by turning the parts. */

const V = 0.068; // one voxel, metres (the duck stands about 2.1 m with its hair)
type Col = number;
type Grid = Map<string, Col>;
const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

function box(g: Grid, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: Col | null | ((x: number, y: number, z: number) => Col | null)) {
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++) {
        const v = typeof c === "function" ? c(x, y, z) : c;
        if (v === null) g.delete(key(x, y, z));
        else g.set(key(x, y, z), v);
      }
}
const clear = (g: Grid, x: number, y: number, z: number) => g.delete(key(x, y, z));

/** a grid of cubes -> one mesh: only faces next to empty space, each face a touch lighter on top and darker
 *  underneath (reads as voxel art under any light) */
function mesh(g: Grid, pivot: [number, number, number]) {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const faces: [number[], number[][], number][] = [
    [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], 0.92],
    [[-1, 0, 0], [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]], 0.92],
    [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], 1.08],
    [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], 0.7],
    [[0, 0, 1], [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]], 1.0],
    [[0, 0, -1], [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], 0.85],
  ];
  const c = new THREE.Color();
  for (const [k, v] of g) {
    const [x, y, z] = k.split(",").map(Number);
    for (const [n, quad, shade] of faces) {
      if (g.has(key(x + n[0], y + n[1], z + n[2]))) continue;
      c.setHex(v).multiplyScalar(shade); // (setHex already turns sRGB into the linear working space)
      const q = quad.map(([a, b, d]) => [(x + a - pivot[0]) * V, (y + b - pivot[1]) * V, (z + d - pivot[2]) * V]);
      for (const i of [0, 1, 2, 0, 2, 3]) {
        pos.push(...q[i]);
        nor.push(...n);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

// palette (from the reference sheet), a touch bright: the renderer's filmic curve darkens a little
const TEAL = 0x2bb39c;
const TEAL_D = 0x1f8f7c;
const WHITE = 0xfafaf6;
const YEL = 0xffe15a;
const YEL_D = 0xf7cf3e;
const ORANGE = 0xffa03a;
const ORANGE_D = 0xf07f1c;
const INK = 0x24203a;
const SOLE = 0xd9d9e2;

/** the parts of a voxel duck (chibi proportions like the reference: a big head, a short body, short legs). Each
 *  part's grid is drawn around its own pivot (hip, shoulder, neck) so it turns in place. */
function buildParts(look: ReturnType<typeof styleOf>) {
  // ---- head: 12 wide (x -6..5), 11 tall (y 0..10), 11 deep (z -5..5); the face is +z, features at z 6
  const head: Grid = new Map();
  box(head, -6, 0, -5, 5, 10, 5, YEL);
  // round it: no edge columns, a softer top
  for (const x of [-6, 5]) for (const z of [-5, 5]) box(head, x, 0, z, x, 10, z, null);
  for (const x of [-6, 5]) box(head, x, 10, -5, x, 10, 5, null);
  box(head, -6, 10, -5, 5, 10, -5, null);
  box(head, -6, 10, 5, 5, 10, 5, null);
  box(head, -6, 0, -5, 5, 0, -5, null);
  // cheeks a shade warmer, and feather tufts behind them
  for (const x of [-6, 5]) box(head, x, 1, 2, x, 4, 4, YEL_D);
  box(head, -7, 2, -1, -7, 4, 0, YEL);
  box(head, -8, 3, -1, -8, 3, -1, YEL);
  box(head, 6, 2, -1, 6, 4, 0, YEL);
  box(head, 7, 3, -1, 7, 3, -1, YEL);
  // big eyes: 3 x 4 whites, a 2 x 2 pupil low and inside with a shine; brows above
  for (const [x0, inner] of [[-4, -2], [1, 1]] as const) {
    box(head, x0, 4, 6, x0 + 2, 7, 6, WHITE);
    const px = inner === -2 ? -3 : 1;
    box(head, px, 4, 6, px + 1, 5, 6, INK);
    box(head, x0, 9, 6, x0 + 2, 9, 6, INK);
  }
  head.set(key(-2, 5, 6), WHITE);
  head.set(key(1, 5, 6), WHITE);
  // the bill: wide and flat, sticking out; the lower beak darker; nostrils; smile corners
  box(head, -5, 2, 6, 4, 3, 8, ORANGE);
  box(head, -4, 1, 6, 3, 1, 7, ORANGE_D);
  head.set(key(-2, 3, 8), ORANGE_D);
  head.set(key(1, 3, 8), ORANGE_D);
  head.set(key(-6, 2, 6), ORANGE_D);
  head.set(key(5, 2, 6), ORANGE_D);
  // a crest of feathers on top
  box(head, -1, 11, -1, 0, 12, 0, YEL);
  head.set(key(1, 11, 0), YEL);
  head.set(key(-1, 13, 0), YEL);

  // ---- hair and accessories
  const H = look.hair;
  const A = look.acc;
  if (look.look === "cap") {
    // a backwards cap: a shell over the top half of the head, the brim out the back, the tuft through the front
    box(head, -7, 7, -6, 6, 11, 6, (x, y, z) => {
      const shell = x === -7 || x === 6 || z === -6 || z === 6 || y === 11;
      if (!shell) return head.get(key(x, y, z)) ?? null;
      if (z === 6 && y < 9) return null; // the front opening shows the forehead
      if ((x === -7 || x === 6) && (z === -6 || z === 6)) return null;
      if (y === 11 && (x === -7 || x === 6 || z === -6 || z === 6)) return null;
      return A;
    });
    box(head, -5, 7, -9, 4, 7, -7, A);
    head.set(key(0, 12, 0), A);
    box(head, -1, 10, 6, 0, 12, 6, YEL);
    head.set(key(1, 11, 6), YEL);
  } else if (look.look === "pony" || look.look === "long" || look.look === "curly") {
    // hair over the top and the back, a fringe over the forehead
    box(head, -7, 7, -6, 6, 11, 5, (x, y, z) => {
      const shell = x === -7 || x === 6 || z === -6 || y === 11;
      if (!shell) return head.get(key(x, y, z)) ?? null;
      if ((x === -7 || x === 6) && z === -6) return null;
      if (y === 11 && (x === -7 || x === 6 || z === -6)) return null;
      return H;
    });
    box(head, -6, 2, -6, 5, 7, -6, H);
    box(head, -5, 9, 6, 4, 10, 6, (x, y) => (y === 10 || x % 2 !== 0 ? H : null));
    if (look.look === "long") {
      box(head, -7, -3, -7, 6, 3, -6, H);
      for (const x of [-7, 6]) box(head, x, -2, -4, x, 7, 3, H);
      // a big bow on top
      box(head, -5, 12, 0, -1, 14, 1, A);
      box(head, 1, 12, 0, 5, 14, 1, A);
      box(head, 0, 12, 0, 0, 13, 1, A);
      head.set(key(-5, 14, 0), H);
      head.set(key(5, 14, 0), H);
    } else if (look.look === "pony") {
      // a band, then the ponytail springing back and curling down
      box(head, -1, 9, -7, 0, 10, -7, A);
      box(head, -2, 9, -9, 1, 11, -8, H);
      box(head, -2, 6, -11, 1, 10, -10, H);
      box(head, -1, 3, -11, 0, 6, -11, H);
      box(head, -1, 2, -10, 0, 2, -10, H);
      // sunglasses / a clip on top
      if (look.acc2 !== undefined) {
        box(head, -5, 12, 2, -2, 12, 4, look.acc2);
        box(head, 1, 12, 2, 4, 12, 4, look.acc2);
      }
    } else {
      // curly: big bumps all round, and a bow
      for (const [x, y, z] of [[-8, 5, -3], [7, 5, -3], [-8, 9, 0], [7, 9, 0], [-5, 12, -2], [4, 12, -2], [-1, 12, -4], [-7, 2, -5], [6, 2, -5], [0, 7, -8], [-4, 7, -7], [3, 7, -7]])
        box(head, x - 1, y - 1, z - 1, x + 1, y + 1, z + 1, H);
      box(head, 2, 12, 2, 6, 14, 3, A);
    }
  } else if (look.look === "hijab") {
    box(head, -7, -2, -6, 6, 11, 6, (x, y, z) => {
      const shell = x === -7 || x === 6 || z === -6 || y === 11 || z === 6;
      if (!shell) return head.get(key(x, y, z)) ?? null;
      if (z === 6 && y > -1 && y < 10 && x > -6 && x < 5) return head.get(key(x, y, z)) ?? null;
      return A;
    });
  } else {
    // tuft: a bigger crest
    box(head, -1, 11, -1, 0, 14, 1, H);
    box(head, -2, 11, 0, -2, 13, 0, H);
    box(head, 1, 11, 0, 1, 13, 0, H);
  }

  // ---- body (pivot at the hips): trousers' top, then an open jacket (10 x 8 x 6) over a white tee
  const body: Grid = new Map();
  box(body, -5, -1, -3, 4, 0, 2, TEAL);
  box(body, -5, 1, -3, 4, 8, 2, TEAL);
  box(body, -1, 1, 3, 0, 8, 3, WHITE); // the tee showing between the open fronts
  box(body, -2, 1, 3, -2, 8, 3, TEAL_D);
  box(body, 1, 1, 3, 1, 8, 3, TEAL_D);
  box(body, 2, 5, 3, 3, 6, 3, TEAL_D); // the pocket
  box(body, -5, 1, -3, 4, 1, 2, TEAL_D); // the hem
  box(body, -4, 9, -3, 3, 9, 1, TEAL_D); // the collar
  box(body, -1, 9, 2, 0, 9, 2, WHITE);
  // a little tail
  box(body, -1, 0, -5, 0, 1, -4, YEL);
  body.set(key(-1, 2, -5), YEL);

  // ---- arms (pivot at the shoulder): 3 x 3 sleeves, a white stripe outside, a cuff, a yellow hand with a thumb
  const arm = (sd: number) => {
    const g: Grid = new Map();
    box(g, -1, -7, -1, 1, 0, 1, TEAL);
    box(g, sd, -6, -1, sd, 0, 1, (x, y, z) => (z === 0 ? WHITE : TEAL));
    box(g, -1, -7, -1, 1, -7, 1, TEAL_D);
    box(g, -1, -10, -1, 1, -8, 1, YEL);
    g.set(key(-sd, -9, 2), YEL);
    return g;
  };
  // ---- legs (pivot at the hip): 4 x 4 trousers, a stripe outside, chunky sneakers
  const leg = (sd: number) => {
    const g: Grid = new Map();
    box(g, -2, -6, -2, 1, 0, 1, TEAL);
    box(g, sd > 0 ? 1 : -2, -6, -1, sd > 0 ? 1 : -2, 0, 0, WHITE);
    box(g, -2, -6, -2, 1, -6, 1, TEAL_D);
    box(g, -2, -9, -2, 1, -7, 3, WHITE);
    box(g, -2, -9, -2, 1, -9, 3, SOLE);
    box(g, -1, -7, 3, 0, -7, 3, SOLE);
    return g;
  };
  return { head, body, armL: arm(1), armR: arm(-1), legL: leg(1), legR: leg(-1) };
}

const geoCache = new Map<string, ReturnType<typeof buildGeos>>();
function buildGeos(char: string) {
  const p = buildParts(styleOf(char));
  return {
    head: mesh(p.head, [0, 0, 0]),
    body: mesh(p.body, [0, 0, 0]),
    armL: mesh(p.armL, [0, 0, 0]),
    armR: mesh(p.armR, [0, 0, 0]),
    legL: mesh(p.legL, [0, 0, 0]),
    legR: mesh(p.legR, [0, 0, 0]),
  };
}
const MAT = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

function numberSprite(num: number) {
  const cv = document.createElement("canvas");
  cv.width = 64;
  cv.height = 32;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#ffffff";
  c.font = "900 26px Arial, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.imageSmoothingEnabled = false;
  c.fillText(String(num).padStart(3, "0"), 32, 17);
  const t = new THREE.CanvasTexture(cv);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** a voxel contestant behind the same interface as the 3D one */
export function makeVoxelDuck(num: number, char: string): ClubDuck {
  let g = geoCache.get(char);
  if (!g) geoCache.set(char, (g = buildGeos(char)));
  const root = new THREE.Group();
  const rig = new THREE.Group();
  root.add(rig);
  const part = (geo: THREE.BufferGeometry, x: number, y: number, z: number) => {
    const piv = new THREE.Group();
    piv.position.set(x * V, y * V, z * V);
    const m = new THREE.Mesh(geo, MAT);
    piv.add(m);
    rig.add(piv);
    return piv;
  };
  // heights in voxels: feet at 0, hips at 10 (legs 10 long), the jacket up to 19, the head from 20
  const legL = part(g.legL, 2, 10, 0);
  const legR = part(g.legR, -2, 10, 0);
  const body = part(g.body, 0, 10, 0);
  const armL = part(g.armL, 6.5, 17.5, -0.5);
  const armR = part(g.armR, -6.5, 17.5, -0.5);
  const head = part(g.head, 0, 20, -0.5);
  // the number on the back
  const tex = numberSprite(num);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(6 * V, 3 * V), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  plate.position.set(-0.5 * V, 5 * V, -3.03 * V);
  plate.rotation.y = Math.PI;
  body.add(plate);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  root.add(shadow);

  let phase = 0;
  let sq = 0;
  const rest = () => {
    for (const p of [legL, legR, armL, armR, head, body]) p.rotation.set(0, 0, 0);
    rig.position.set(0, 0, 0);
    rig.rotation.set(0, 0, 0);
  };
  return {
    root,
    pose(t, dt, speed, flags, airY) {
      rest();
      const RUN = flags & 1;
      const STUN = flags & 2;
      const GRAB = flags & 4;
      const HELD = flags & 8;
      const PUSH = flags & 16;
      const AIR = flags & 32;
      phase += dt * (5 + speed * 2.4);
      const run = RUN ? Math.min(1, speed / 4) : 0;
      const sw = Math.sin(phase) * run;
      rig.position.y = airY + Math.abs(Math.sin(phase)) * 0.06 * run;
      body.rotation.x = 0.12 * run;
      legL.rotation.x = AIR ? -0.7 : sw * 0.9;
      legR.rotation.x = AIR ? 0.35 : -sw * 0.9;
      if (PUSH) {
        armL.rotation.x = armR.rotation.x = -1.6;
        body.rotation.x = 0.3;
      } else if (GRAB) {
        armL.rotation.set(-1.3, 0, -0.35);
        armR.rotation.set(-1.3, 0, 0.35);
      } else if (STUN || HELD) {
        armL.rotation.set(Math.sin(t * 18) * 0.6, 0, -1.4);
        armR.rotation.set(-Math.sin(t * 18) * 0.6, 0, 1.4);
        rig.rotation.z = Math.sin(t * 22) * 0.2;
      } else if (AIR) {
        armL.rotation.z = -2.4;
        armR.rotation.z = 2.4;
      } else {
        armL.rotation.x = -sw * 1.1;
        armR.rotation.x = sw * 1.1;
        // idle: a little breath
        if (!RUN) head.rotation.x = Math.sin(t * 2) * 0.03;
      }
      sq += (0 - sq) * Math.min(1, dt * 10);
      rig.scale.set(1 + sq * 0.5, 1 / (1 + sq), 1 + sq * 0.5);
      shadow.visible = true;
      shadow.scale.setScalar(Math.max(0.4, 1 - airY * 0.25));
    },
    squash(k) {
      sq = Math.min(0.4, sq + k);
    },
    launched(since) {
      rest();
      armL.rotation.z = -2.6;
      armR.rotation.z = 2.6;
      legL.rotation.x = -0.6;
      rig.position.set(0, since * 8 - since * since * 3.2, -since * 3.5);
      rig.rotation.set(-since * 6, 0, since * 3);
      shadow.visible = since < 0.4;
      root.visible = since < 2.2;
    },
    celebrate(t) {
      rest();
      rig.position.y = Math.abs(Math.sin(t * 7)) * 0.3;
      armL.rotation.z = -2.7 + Math.sin(t * 14) * 0.25;
      armR.rotation.z = 2.7 - Math.sin(t * 14) * 0.25;
    },
    setVisible(v) {
      root.visible = v;
    },
    dispose() {
      tex.dispose();
      (plate.material as THREE.Material).dispose();
      plate.geometry.dispose();
      shadow.geometry.dispose();
      (shadow.material as THREE.Material).dispose();
    },
  };
}

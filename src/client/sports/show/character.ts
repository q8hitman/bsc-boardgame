import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

/** The survival show's contestants as real 3D characters: the club ducks (tools/blender/show_duck.py ->
 *  assets/show/duck.glb) in the show tracksuit with their own hair / cap / bow / hijab, cel-shaded with an ink
 *  outline, a number on the back, and the rig's animations (Idle, Run, Push, Grab, Stun, Jump, Fall, Win). */

export type Look = "pony" | "long" | "cap" | "tuft" | "curly" | "hijab";
export interface CharStyle {
  look: Look;
  hair: number;
  acc: number;
  acc2?: number;
}

const BLOND = 0xffe7a0;
const GOLD = 0xf6d47a;
/** how each club character looks on the show, read off their sprites (assets/football/<id>-blue.png): the hair
 *  shape, the hair colour, and the colour of their bow / cap / band / glasses */
export const STYLES: Record<string, CharStyle> = {
  abdullah: { look: "cap", hair: BLOND, acc: 0x2a2a33 },
  motivator: { look: "tuft", hair: BLOND, acc: 0x3a8ee6 },
  ahmad: { look: "tuft", hair: BLOND, acc: 0xffffff },
  camel: { look: "tuft", hair: GOLD, acc: 0xffffff },
  abdulrahman: { look: "tuft", hair: BLOND, acc: 0x2fa34a },
  fayzah: { look: "pony", hair: BLOND, acc: 0x2fb5a8, acc2: 0x8a5ad6 },
  rawan: { look: "long", hair: BLOND, acc: 0xff6fb0 },
  shouq: { look: "pony", hair: BLOND, acc: 0x2fb5a8, acc2: 0x2fb5a8 },
  loujain: { look: "long", hair: BLOND, acc: 0x7a4cd6 },
  bassam: { look: "tuft", hair: BLOND, acc: 0x3a8ee6 },
  ali: { look: "cap", hair: BLOND, acc: 0x6b7a2a },
  ruaa: { look: "long", hair: GOLD, acc: 0x2a2a33 },
  hora: { look: "curly", hair: GOLD, acc: 0x7a4a24 },
  zainab: { look: "curly", hair: GOLD, acc: 0xff8a1e },
  amna: { look: "pony", hair: GOLD, acc: 0x3a6fd6, acc2: 0x3a6fd6 },
  tima: { look: "long", hair: GOLD, acc: 0xe0202c },
  hajar: { look: "curly", hair: GOLD, acc: 0x8a3fc6 },
  abdullah2: { look: "cap", hair: BLOND, acc: 0x23305e },
  jenan: { look: "curly", hair: 0x7a4a2a, acc: 0xc86ad6 },
  maha: { look: "pony", hair: BLOND, acc: 0x23305e, acc2: 0x9aa0aa },
  samiyeh: { look: "long", hair: BLOND, acc: 0xff8fbf },
  ritaj: { look: "pony", hair: GOLD, acc: 0xc81e2c, acc2: 0xc81e2c },
  sheikha: { look: "long", hair: GOLD, acc: 0x9a5ad6 },
  aya: { look: "pony", hair: BLOND, acc: 0x2fa34a, acc2: 0x2fa34a },
  maryam: { look: "pony", hair: GOLD, acc: 0x3a8ee6, acc2: 0x3a8ee6 },
  haneen: { look: "pony", hair: BLOND, acc: 0xe0202c, acc2: 0x9aa0aa },
};
export const styleOf = (char: string): CharStyle => STYLES[char] ?? { look: "tuft", hair: BLOND, acc: 0xffffff };

let ramp: THREE.DataTexture | null = null;
function toonRamp() {
  if (ramp) return ramp;
  ramp = new THREE.DataTexture(new Uint8Array([105, 105, 105, 255, 190, 190, 190, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
  ramp.needsUpdate = true;
  return ramp;
}

/** the ink outline: the same skinned mesh drawn inside out, pushed out along its normals (after skinning) */
function outlineMaterial(width: number) {
  const m = new THREE.MeshBasicMaterial({ color: 0x1b1440, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\ntransformed += normalize( objectNormal ) * ${width.toFixed(4)};`);
  };
  return m;
}

let gltf: Promise<{ scene: THREE.Group; clips: THREE.AnimationClip[] }> | null = null;
export function loadDuck() {
  gltf ??= new GLTFLoader().loadAsync("assets/show/duck.glb").then((g) => ({ scene: g.scene, clips: g.animations }));
  return gltf;
}

function numberTexture(num: number) {
  const cv = document.createElement("canvas");
  cv.width = 128;
  cv.height = 128;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#ffffff";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = "900 70px Arial, sans-serif";
  c.fillText(String(num).padStart(3, "0"), 64, 68);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  // crisp in the pixel look (no blurry mipmaps)
  t.generateMipmaps = false;
  t.minFilter = t.magFilter = THREE.NearestFilter;
  return t;
}

export interface ShowDuck {
  root: THREE.Group;
  /** play the right animation for what the duck is doing (speed in m/s) */
  setState(s: "idle" | "run" | "push" | "grab" | "stun" | "jump" | "fall" | "win", speed?: number): void;
  update(dt: number): void;
  dispose(): void;
}

export async function makeShowDuck(char: string, num: number): Promise<ShowDuck> {
  const { scene, clips } = await loadDuck();
  const root = cloneSkinned(scene) as THREE.Group;
  const st = styleOf(char);
  const mats = new Map<string, THREE.Material>();
  const colorFor: Record<string, number> = {
    suit: 0x169e86, trim: 0xffffff, skin: 0xffd23f, bill: 0xff8a1e, eye: 0xffffff, pupil: 0x1b1440,
    shoe: 0xf4f4f4, sole: 0x1b1440, hair: st.hair, acc: st.acc, acc2: st.acc2 ?? st.acc,
  };
  const matFor = (name: string) => {
    let m = mats.get(name);
    if (!m) {
      // the body carries its colours per vertex (one material, one draw); hair and accessories take this
      // character's colours
      m = name === "body"
        ? new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: toonRamp() })
        : new THREE.MeshToonMaterial({ color: colorFor[name] ?? 0xffffff, gradientMap: toonRamp() });
      mats.set(name, m);
    }
    return m;
  };
  const outline = outlineMaterial(0.012);
  const skinned: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    // only this character's hair set
    const nm = mesh.name.startsWith("hair_") ? mesh.name : mesh.parent?.name ?? "";
    if (nm.startsWith("hair_") && !nm.startsWith(`hair_${st.look}`)) {
      mesh.visible = false;
      return;
    }
    const src = mesh.material as THREE.Material | THREE.Material[];
    mesh.material = Array.isArray(src) ? src.map((m) => matFor(m.name)) : matFor(src.name);
    if (mesh.isSkinnedMesh) skinned.push(mesh);
  });
  // ink outlines (skinned copies drawn inside out)
  for (const m of skinned) {
    if (!m.visible) continue;
    const o = new THREE.SkinnedMesh(m.geometry, outline);
    o.bind(m.skeleton, m.bindMatrix);
    o.frustumCulled = false;
    m.parent!.add(o);
  }
  root.traverse((o) => ((o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).frustumCulled = false) : 0));
  // the number on the back of the jacket, riding on the chest bone
  const chest = root.getObjectByName("chest");
  const numTex = numberTexture(num);
  const numMat = new THREE.MeshBasicMaterial({ map: numTex, transparent: true, depthWrite: false });
  if (chest) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), numMat);
    // chest bone space: y runs up the spine; the back is +z in three after the glTF turn (front is -Y in Blender)
    plate.position.set(0, 0.14, -0.25);
    plate.rotation.y = Math.PI;
    chest.add(plate);
  }
  // animations
  const mixer = new THREE.AnimationMixer(root);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const c of clips) {
    const a = mixer.clipAction(c);
    if (c.name === "Push" || c.name === "Fall") {
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
    }
    actions.set(c.name, a);
  }
  let cur: THREE.AnimationAction | null = null;
  let curName = "";
  const play = (name: string, fade = 0.15) => {
    const a = actions.get(name);
    if (!a || name === curName) return a;
    a.reset().play();
    if (cur) a.crossFadeFrom(cur, fade, false);
    cur = a;
    curName = name;
    return a;
  };
  play("Idle", 0);
  return {
    root,
    setState(s, speed = 0) {
      const name = { idle: "Idle", run: "Run", push: "Push", grab: "Grab", stun: "Stun", jump: "Jump", fall: "Fall", win: "Win" }[s];
      const a = play(name, s === "push" ? 0.06 : 0.15);
      if (s === "run" && cur) cur.timeScale = Math.max(0.6, Math.min(1.6, speed / 4.5));
      void a;
    },
    update(dt) {
      mixer.update(dt);
    },
    dispose() {
      mixer.stopAllAction();
      mats.forEach((m) => m.dispose());
      outline.dispose();
      numTex.dispose();
      numMat.dispose();
    },
  };
}


/** The same contestant behind the simple interface the show's views use (pose from the frame flags each frame,
 *  squash on impacts, the throw-out when caught, the celebration past the line). The model loads in the
 *  background; until then there is just the shadow. */
export interface ClubDuck {
  root: THREE.Group;
  pose(t: number, dt: number, speed: number, flags: number, airY: number): void;
  squash(k: number): void;
  launched(since: number): void;
  celebrate(t: number, dt?: number): void;
  setVisible(v: boolean): void;
  dispose(): void;
}

export function makeClubDuck(num: number, char: string): ClubDuck {
  const root = new THREE.Group();
  const rig = new THREE.Group();
  root.add(rig);
  let duck: ShowDuck | null = null;
  let dead = false;
  void makeShowDuck(char, num).then((d) => {
    if (dead) return d.dispose();
    duck = d;
    rig.add(d.root);
  });
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  root.add(shadow);
  let sq = 0;
  let lastDt = 1 / 60;
  const squashStep = (dt: number) => {
    sq += (0 - sq) * Math.min(1, dt * 10);
    const s = 1 + sq;
    rig.scale.set(1 + sq * 0.5, 1 / s, 1 + sq * 0.5);
  };
  return {
    root,
    pose(_t, dt, speed, flags, airY) {
      lastDt = dt;
      rig.position.set(0, airY, 0);
      rig.rotation.set(0, 0, 0);
      shadow.visible = true;
      shadow.scale.setScalar(Math.max(0.4, 1 - airY * 0.25));
      const state = flags & 16 ? "push" : flags & (2 | 8) ? "stun" : flags & 4 ? "grab" : flags & 32 ? "jump" : flags & 1 ? "run" : "idle";
      duck?.setState(state, speed);
      duck?.update(dt);
      squashStep(dt);
    },
    squash(k) {
      sq = Math.min(0.4, sq + k);
    },
    launched(since) {
      // caught: knocked flat and thrown up and back, spinning, then gone
      duck?.setState("fall");
      duck?.update(lastDt);
      rig.position.set(0, since * 8 - since * since * 3.2, -since * 3.5);
      rig.rotation.set(-since * 6, 0, since * 3);
      shadow.visible = since < 0.4;
      root.visible = since < 2.2;
    },
    celebrate(_t, dt = lastDt) {
      rig.position.set(0, 0, 0);
      rig.rotation.set(0, 0, 0);
      duck?.setState("win");
      duck?.update(dt);
    },
    setVisible(v) {
      root.visible = v;
    },
    dispose() {
      dead = true;
      duck?.dispose();
      shadow.geometry.dispose();
      (shadow.material as THREE.Material).dispose();
    },
  };
}

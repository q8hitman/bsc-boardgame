import * as THREE from "three";
import { RL_LEN } from "../../../shared/redlight";
import { buildArena } from "./arena3d";
import { makeDoll } from "./doll3d";
import { makeDuck } from "./duck3d";

/** Development only: a turntable of contestant ducks on a plain floor, to judge the model and the shading.
 *  From the console: (await import("/src/client/sports/redlight/preview.ts")).previewDucks() */
export function previewDucks(chars = ["fayzah", "ali", "ahmad", "tima", "rawan", "shouq"]) {
  const cv = document.createElement("canvas");
  cv.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:99999";
  document.body.appendChild(cv);
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
  r.setPixelRatio(Math.min(2, devicePixelRatio));
  r.setSize(innerWidth, innerHeight, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fd8ff);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc8a27a, 1.2));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  sun.position.set(4, 8, 6);
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshLambertMaterial({ color: 0xf0c98a }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const cam = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.1, 100);
  cam.position.set(0, 2.2, 7.5);
  cam.lookAt(0, 0.9, 0);
  const ducks = chars.map((c, i) => {
    const d = makeDuck(100 + i * 37, c);
    d.root.position.set((i - (chars.length - 1) / 2) * 1.4, 0, 0);
    scene.add(d.root);
    return d;
  });
  const flagsFor = [0, 1, 16, 4, 2, 1];
  let t = 0;
  let last = performance.now();
  const frame = (spin: number) => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;
    ducks.forEach((d, i) => {
      if (!Number.isNaN(spin)) d.root.rotation.y = spin;
      d.pose(t, dt, flagsFor[i % flagsFor.length] & 1 ? 5 : 0, flagsFor[i % flagsFor.length], 0);
    });
    r.render(scene, cam);
  };
  return { frame, cam, scene, ducks, close: () => cv.remove() };
}

/** Development only: the picture on the game's card (assets/thumbs/redlight.jpg): the doll watching with red eyes,
 *  the field full of ducks frozen mid-run, one being thrown out. Returns a JPEG data URL (w x h). */
export async function stageThumb(w = 960, h = 540) {
  const cv = document.createElement("canvas");
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(w, h, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  buildArena(scene);
  const doll = makeDoll();
  doll.root.position.set(0, 0, RL_LEN + 10);
  doll.root.rotation.y = Math.PI;
  scene.add(doll.root);
  doll.setFacing(1, 0.4, true);
  const chars = ["fayzah", "ali", "ahmad", "tima", "rawan", "shouq", "loujain", "bassam", "ruaa", "hora", "zainab", "amna", "hajar", "jenan", "maha", "samiyeh"];
  // a frozen crowd two-thirds down the field: some caught mid-stride, one being thrown out
  const z0 = RL_LEN - 12;
  const { makeVoxelDuck: makeClubDuck } = await import("../show/voxduck");
  const ducks = chars.map((c, i) => {
    const d = makeClubDuck(17 + i * 29, c);
    const row = Math.floor(i / 6);
    d.root.position.set(-11 + (i % 6) * 4.4 + (row % 2) * 2.1 + Math.sin(i * 3.1) * 0.6, 0, z0 - row * 3.2 + Math.cos(i * 1.7) * 1.1);
    d.root.rotation.y = Math.sin(i * 2.3) * 0.25;
    scene.add(d.root);
    return d;
  });
  // let every model come in
  await new Promise((res) => setTimeout(res, 900));
  ducks.forEach((d, i) => {
    if (i === 2) d.launched(0.32);
    else if (i === 3) d.pose(0.3, 0.2, 0, 16, 0); // a troll shoving
    else if (i === 4) d.pose(0.3, 0.2, 0, 2, 0); // the one shoved
    else d.pose(0.1 + i * 0.37, 0.05 + (i % 4) * 0.07, i % 3 === 0 ? 4 : 0, i % 3 === 0 ? 1 : 0, 0);
  });
  const cam = new THREE.PerspectiveCamera(44, w / h, 0.1, 400);
  cam.position.set(-4.5, 5, z0 - 13);
  cam.lookAt(0.5, 4.4, RL_LEN + 6);
  // the doll's look on the one being thrown out
  const target = ducks[2].root.position.clone().add(new THREE.Vector3(0, 2.6, -1.2));
  ducks[2].root.updateMatrixWorld(true);
  scene.updateMatrixWorld(true);
  const from = doll.eyes();
  const len = from.distanceTo(target);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.2, len, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xff2030, transparent: true, opacity: 0.8 }));
  beam.position.copy(from).add(target).multiplyScalar(0.5);
  beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), target.clone().sub(from).normalize());
  scene.add(beam);
  r.render(scene, cam);
  const url = cv.toDataURL("image/jpeg", 0.88);
  r.dispose();
  return url;
}

/** Development only: the new 3D club ducks (assets/show/duck.glb) side by side, each in a different animation.
 *  (await import("/src/client/sports/redlight/preview.ts")).previewShow() then .frame(spin) */
export async function previewShow(chars = ["fayzah", "tima", "ali", "ahmad", "rawan", "hora"]) {
  const { makeShowDuck } = await import("../show/character");
  const cv = document.createElement("canvas");
  cv.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:99999";
  document.body.appendChild(cv);
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(Math.min(2, devicePixelRatio));
  r.setSize(innerWidth, innerHeight, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fd8ff);
  scene.add(new THREE.HemisphereLight(0xe8f6ff, 0xd8a868, 1.25));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.0);
  sun.position.set(-3, 8, 6);
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshLambertMaterial({ color: 0xf0c98a }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const cam = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 100);
  cam.position.set(0, 1.6, 9);
  cam.lookAt(0, 0.95, 0);
  const states = ["idle", "run", "push", "grab", "idle", "win"] as const;
  const ducks = await Promise.all(chars.map((c, i) => makeShowDuck(c, 101 + i * 37)));
  ducks.forEach((d, i) => {
    d.root.position.set((i - (chars.length - 1) / 2) * 1.35, 0, 0);
    scene.add(d.root);
    d.setState(states[i % states.length], 5);
  });
  const frame = (spin: number, t = 0.3) => {
    ducks.forEach((d) => {
      if (!Number.isNaN(spin)) d.root.rotation.y = spin;
      d.update(t);
    });
    r.render(scene, cam);
  };
  return { frame, ducks, cam, close: () => cv.remove() };
}


/** Development only: the voxel contestants (show/voxduck.ts) side by side.
 *  (await import("/src/client/sports/redlight/preview.ts")).previewVox(["abdullah", ...], [rotations], flags) */
export async function previewVox(chars: string[], rots: number[] = [], flags = 0, camAt: [number, number, number] = [0, 1.3, 9]) {
  const { makeVoxelDuck } = await import("../show/voxduck");
  document.querySelectorAll("canvas.pv").forEach((c) => c.remove());
  const cv = document.createElement("canvas");
  cv.className = "pv";
  cv.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:99999";
  document.body.appendChild(cv);
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(Math.min(2, devicePixelRatio));
  r.setSize(innerWidth, innerHeight, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa6dcff);
  scene.add(new THREE.HemisphereLight(0xeef8ff, 0xd8b07a, 1.4));
  const sun = new THREE.DirectionalLight(0xfff2dc, 2.2);
  sun.position.set(-4, 9, 7);
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshLambertMaterial({ color: 0xf0c98a }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const cam = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 100);
  cam.position.set(...camAt);
  cam.lookAt(0, 0.95, 0);
  const ducks = chars.map((c, i) => {
    const d = makeVoxelDuck(101 + i * 37, c);
    d.root.position.set((i - (chars.length - 1) / 2) * 1.5, 0, 0);
    d.root.rotation.y = rots[i] ?? 0;
    d.pose(0.4, 0.016, flags & 1 ? 4.5 : 0, flags, 0);
    scene.add(d.root);
    return d;
  });
  r.render(scene, cam);
  return { ducks, cam, shot: () => (r.render(scene, cam), cv.toDataURL("image/jpeg", 0.9)) };
}

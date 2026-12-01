import * as THREE from "three";
import type { ClubDuck } from "./character";

/** HD-2D contestants: the club's own pixel-art ducks (assets/football/<id>-blue.png, 6 frames of 64 x 72: idle,
 *  run 1-4, kick; extra/<id>-blue.png: sprint 1-4, slide, trap, skill, celebrate) standing in the 3D world as flat
 *  cards that always face the camera, crisp pixels (nearest filtering), flipped to face the way they run on
 *  screen. The number rides under the feet on a little tag. */

const FW = 64;
const FH = 72;
const H = 1.75; // how tall a frame stands in the world (metres)
const W = (H * FW) / FH;

const texCache = new Map<string, THREE.Texture>();
/** back strips that loaded / are missing; a duck without one keeps showing its side */
const backState = new Map<string, "ok" | "missing" | "loading">();
function strip(url: string) {
  let t = texCache.get(url);
  if (!t) {
    t = new THREE.TextureLoader().load(url);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    texCache.set(url, t);
  }
  return t;
}

const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpV = new THREE.Vector3();
const camRight = new THREE.Vector3();
const camFwd = new THREE.Vector3();

export function makeSpriteDuck(num: number, char: string): ClubDuck {
  const root = new THREE.Group();
  const rig = new THREE.Group();
  root.add(rig);
  // two cards: the main strip and the extra poses (only one shows at a time)
  const mk = (url: string, frames: number) => {
    const tex = strip(url).clone();
    tex.needsUpdate = true;
    tex.repeat.set(1 / frames, 1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide }));
    m.position.y = H / 2 - 0.04;
    m.renderOrder = 2;
    return { m, tex, frames };
  };
  const main = mk(`assets/football/${char}-blue.png`, 6);
  const extra = mk(`assets/football/extra/${char}-blue.png`, 8);
  // the back view (assets/football/back/<id>-blue.png: idle, run 1-4), shown while the camera looks at the duck's back
  const backUrl = `assets/football/back/${char}-blue.png`;
  if (!backState.has(backUrl)) {
    // loaded by hand so a duck with no back strip yet fails quietly (no texture error)
    backState.set(backUrl, "loading");
    const img = new Image();
    const t = new THREE.Texture(img);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    texCache.set(backUrl, t);
    img.onload = () => {
      t.needsUpdate = true;
      backState.set(backUrl, "ok");
    };
    img.onerror = () => backState.set(backUrl, "missing");
    img.src = backUrl;
  }
  const back = mk(backUrl, 5);
  const card = new THREE.Group(); // turns to face the camera
  card.add(main.m, extra.m, back.m);
  extra.m.visible = false;
  back.m.visible = false;
  rig.add(card);
  // the contestant number on a small tag at the feet
  const cv = document.createElement("canvas");
  cv.width = 48;
  cv.height = 20;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#1f8f7c";
  c.fillRect(0, 0, 48, 20);
  c.fillStyle = "#ffffff";
  c.font = "bold 16px monospace";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(String(num).padStart(3, "0"), 24, 11);
  const tagTex = new THREE.CanvasTexture(cv);
  tagTex.magFilter = tagTex.minFilter = THREE.NearestFilter;
  tagTex.generateMipmaps = false;
  tagTex.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.14), new THREE.MeshBasicMaterial({ map: tagTex }));
  tag.position.y = -0.02;
  card.add(tag);
  tag.position.set(0, H + 0.02, 0);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  root.add(shadow);

  let phase = 0;
  let flip = 1;
  let spin = 0;
  let seenFromBack = false; // with hysteresis, so the view does not flicker at the boundary
  let want: { which: "main" | "extra"; frame: number; run: number } = { which: "main", frame: 0, run: -1 };
  const apply = () => {
    const useBack = seenFromBack && want.run >= 0 && backState.get(backUrl) === "ok";
    const s = useBack ? back : want.which === "main" ? main : extra;
    main.m.visible = s === main;
    extra.m.visible = s === extra;
    back.m.visible = s === back;
    s.tex.offset.x = (useBack ? want.run : want.frame) / s.frames;
  };
  /** run: the back-strip frame for this pose (0 idle, 1-4 run), or -1 when the pose has no back view */
  const show = (which: "main" | "extra", frame: number, run = -1) => {
    want = { which, frame, run };
    apply();
  };
  // every render: the card faces the camera (turning about the vertical only), flipped to the side it runs to
  card.onBeforeRender = () => {};
  main.m.onBeforeRender = extra.m.onBeforeRender = back.m.onBeforeRender = (_r, _s, cam) => {
    // the mesh drawn this frame was chosen before this call; a view switch shows from the next frame
    const drawingBack = back.m.visible;
    root.getWorldQuaternion(tmpQ);
    const parentYaw = new THREE.Euler().setFromQuaternion(tmpQ, "YXZ").y;
    tmpE.setFromQuaternion(cam.quaternion, "YXZ");
    card.rotation.set(0, tmpE.y - parentYaw, spin);
    // which way the duck faces on screen: its forward against the camera's right
    camRight.set(1, 0, 0).applyQuaternion(cam.quaternion);
    tmpV.set(Math.sin(parentYaw), 0, Math.cos(parentYaw));
    const side = tmpV.dot(camRight);
    // seen from behind when the duck faces the way the camera looks (enter under ~50 degrees, leave past ~62)
    camFwd.set(0, 0, -1).applyQuaternion(cam.quaternion);
    camFwd.y = 0;
    if (camFwd.lengthSq() > 1e-4) {
      camFwd.normalize();
      const along = tmpV.dot(camFwd);
      const nowBack = seenFromBack ? along > 0.47 : along > 0.64;
      if (nowBack !== seenFromBack) {
        seenFromBack = nowBack;
        apply();
      }
    }
    if (Math.abs(side) > 0.15) flip = side > 0 ? 1 : -1;
    card.scale.x = drawingBack ? 1 : flip;
    tag.scale.x = card.scale.x; // the number always reads the right way round
    card.updateMatrixWorld(true);
  };
  return {
    root,
    pose(_t, dt, speed, flags, airY) {
      spin = 0;
      rig.position.set(0, airY, 0);
      shadow.visible = true;
      shadow.scale.setScalar(Math.max(0.4, 1 - airY * 0.25));
      const RUN = flags & 1;
      phase += dt * (6 + speed * 1.6);
      if (flags & 16) show("main", 5); // a shove: the kick pose
      else if (flags & (2 | 8)) {
        show("extra", 4); // knocked about: the slide pose, wobbling
        spin = Math.sin(phase * 3) * 0.25;
      } else if (flags & 4) show("extra", 5); // grabbing: the trap pose
      else if (flags & 32) show("extra", 1); // in the air
      else if (RUN) {
        const k = Math.floor(phase) % 4;
        show(speed > 4.6 ? "extra" : "main", speed > 4.6 ? k : 1 + k, 1 + k);
      } else show("main", 0, 0);
    },
    squash() {},
    launched(since) {
      show("extra", 4);
      spin = since * 9;
      rig.position.set(0, since * 8 - since * since * 3.2, -since * 3.5);
      shadow.visible = since < 0.4;
      root.visible = since < 2.2;
    },
    celebrate(t) {
      spin = 0;
      show("extra", 7);
      rig.position.y = Math.abs(Math.sin(t * 6)) * 0.25;
    },
    setVisible(v) {
      root.visible = v;
    },
    dispose() {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      back.tex.dispose();
      main.tex.dispose();
      extra.tex.dispose();
      tagTex.dispose();
    },
  };
}

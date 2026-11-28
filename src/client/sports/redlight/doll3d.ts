import * as THREE from "three";
import { outline, toon } from "./duck3d";

/** The giant duck doll at the end of the field (our own design: a big rubber-duck girl in a blue-and-white
 *  striped dress with a sadu belt, a red bow and wing-hands). Its head turns: back to the field while it sings,
 *  round to face the field when it watches, eyes glowing red. About 9 m tall. */
export interface Doll3D {
  root: THREE.Group;
  /** 0 = back to the field, 1 = watching; the head turns (the body follows a little) */
  setFacing(f: number, t: number, watching: boolean): void;
  /** world position of the eyes (for the look that lands on a caught duck) */
  eyes(): THREE.Vector3;
}

function dressTexture() {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 256;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, 256, 256);
  c.fillStyle = "#2f6fd6";
  for (let x = 0; x < 256; x += 32) c.fillRect(x, 0, 16, 256);
  // the sadu belt near the top (red with white triangles and a dark line)
  c.fillStyle = "#8b1e2d";
  c.fillRect(0, 20, 256, 30);
  c.fillStyle = "#ffffff";
  for (let x = 0; x < 256; x += 16) {
    c.beginPath();
    c.moveTo(x, 46);
    c.lineTo(x + 8, 26);
    c.lineTo(x + 16, 46);
    c.closePath();
    c.fill();
  }
  c.fillStyle = "#1b1440";
  c.fillRect(0, 50, 256, 4);
  // a white hem
  c.fillStyle = "#e8e8f0";
  c.fillRect(0, 236, 256, 20);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(2, 1);
  return t;
}

export function makeDoll(): Doll3D {
  const root = new THREE.Group();
  const S = 5.6; // overall scale: the doll is built ~2.1 units tall, so ~12 m
  const body = new THREE.Group();
  body.scale.setScalar(S);
  root.add(body);
  const yellow = toon(0xffd23f);
  const orange = toon(0xff8a1e);
  // a wooden plinth
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, 0.12, 24), toon(0xb97a3e));
  plinth.position.y = 0.06;
  outline(plinth, 1.04);
  body.add(plinth);
  // legs and big webbed feet
  for (const sd of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.34, 10), orange);
    leg.position.set(sd * 0.14, 0.3, 0);
    body.add(leg);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), orange);
    foot.scale.set(1.1, 0.35, 1.6);
    foot.position.set(sd * 0.15, 0.15, 0.06);
    outline(foot, 1.08);
    body.add(foot);
  }
  // the dress: a flared cone (lathe) with stripes and the belt
  const prof = [new THREE.Vector2(0.44, 0), new THREE.Vector2(0.42, 0.05), new THREE.Vector2(0.27, 0.62), new THREE.Vector2(0.22, 0.7)];
  const dress = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), toon(0xffffff, dressTexture()));
  dress.rotation.y = Math.PI; // the texture's start (the belt seam) at the back
  dress.position.y = 0.44;
  // outline: a slightly bigger copy, inside out
  const dressLine = new THREE.Mesh(new THREE.LatheGeometry(prof.map((p) => new THREE.Vector2(p.x * 1.04 + 0.01, p.y)), 32), new THREE.MeshBasicMaterial({ color: 0x1b1440, side: THREE.BackSide }));
  dress.add(dressLine);
  body.add(dress);
  // shoulders / chest
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.25, 20, 14), yellow);
  chest.scale.set(1, 0.7, 0.85);
  chest.position.y = 1.16;
  outline(chest, 1.05);
  body.add(chest);
  // wing-arms
  for (const sd of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), yellow);
    wing.scale.set(0.6, 1.9, 0.9);
    wing.position.set(sd * 0.3, 1.0, 0.02);
    wing.rotation.z = sd * 0.3;
    outline(wing, 1.08);
    body.add(wing);
  }
  // the head turns on its own pivot
  const headPivot = new THREE.Group();
  headPivot.position.y = 1.32;
  body.add(headPivot);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 28, 20), yellow);
  head.position.y = 0.36;
  outline(head, 1.04);
  headPivot.add(head);
  // the face (front, +z)
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x1b1440 });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xff2a3a, transparent: true, opacity: 0, depthWrite: false });
  const eyesAt: THREE.Object3D[] = [];
  for (const sd of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), eyeMat);
    eye.scale.set(1, 1.25, 0.6);
    eye.position.set(sd * 0.16, 0.44, 0.35);
    headPivot.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), pupilMat);
    pupil.position.set(sd * 0.16, 0.43, 0.42);
    headPivot.add(pupil);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), glowMat);
    glow.position.copy(pupil.position);
    headPivot.add(glow);
    eyesAt.push(pupil);
    // cheeks
    const cheek = new THREE.Mesh(new THREE.CircleGeometry(0.07, 14), new THREE.MeshBasicMaterial({ color: 0xff7aa8, transparent: true, opacity: 0.6 }));
    cheek.position.set(sd * 0.27, 0.27, 0.34);
    cheek.rotation.y = sd * 0.6;
    headPivot.add(cheek);
  }
  const bill = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 12), orange);
  bill.scale.set(1.3, 0.42, 1.05);
  bill.position.set(0, 0.25, 0.38);
  outline(bill, 1.07);
  headPivot.add(bill);
  // from behind: a curl of feathers
  const curl = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.025, 8, 16, Math.PI * 1.5), toon(0xe6b800));
  curl.position.set(0, 0.36, -0.42);
  headPivot.add(curl);
  // the red bow on top
  const red = toon(0xe8202f);
  for (const sd of [-1, 1]) {
    const loop = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.26, 4), red);
    loop.rotation.z = sd * Math.PI / 2;
    loop.position.set(sd * 0.14, 0.8, 0);
    outline(loop, 1.08);
    headPivot.add(loop);
  }
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), red);
  knot.position.y = 0.8;
  headPivot.add(knot);

  const tmp = new THREE.Vector3();
  return {
    root,
    setFacing(f, t, watching) {
      // turning: the head swings round first, the body follows a little; a sway while it sings
      const ang = Math.PI * (1 - f);
      headPivot.rotation.y = ang;
      body.rotation.y = ang * 0.15 + (f < 0.05 ? Math.sin(t * 2.2) * 0.05 : 0);
      headPivot.rotation.z = f < 0.05 ? Math.sin(t * 4.4) * 0.06 : 0;
      glowMat.opacity = watching ? 0.55 + Math.sin(t * 14) * 0.25 : 0;
      pupilMat.color.setHex(watching ? 0xff2030 : 0x1b1440);
    },
    eyes() {
      return eyesAt[0].getWorldPosition(tmp).clone().add(eyesAt[1].getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
    },
  };
}

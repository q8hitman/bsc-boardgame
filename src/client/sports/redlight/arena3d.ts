import * as THREE from "three";
import { RL_HALF_W, RL_LEN } from "../../../shared/redlight";
import { outline, toon } from "./duck3d";

/** The «ضوء أحمر، ضوء أخضر» arena: a sand field between tall walls painted with a Kuwaiti sky (clouds, gulls, the Kuwait
 *  Towers), a white start line, a chequered finish line, bunting along the wall tops, a big palm behind the doll,
 *  warm sunlight. Returns a tick for the moving bits (clouds on the mural drift, bunting sways). */

const WALL_H = 11;
const BACK = -9; // the wall behind the start
const FRONT = RL_LEN + 18; // the wall behind the doll

function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

/** the painted sky on the walls: a soft gradient, puffy clouds, gulls, and here and there the Kuwait Towers */
function muralTexture(towers: boolean, seed: number) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return canvas(1024, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "#5fb3ff");
    g.addColorStop(0.75, "#bfe6ff");
    g.addColorStop(1, "#e6f6ff");
    c.fillStyle = g;
    c.fillRect(0, 0, 1024, 256);
    // clouds: clusters of white circles with a soft blue underside
    for (let i = 0; i < 9; i++) {
      const cx = rnd() * 1024;
      const cy = 40 + rnd() * 120;
      const k = 0.7 + rnd() * 0.8;
      for (const [dx, dy, r] of [[0, 0, 26], [28, 6, 22], [-28, 8, 20], [12, -14, 18], [-12, -10, 16]]) {
        c.fillStyle = "#d8ecff";
        c.beginPath();
        c.arc(cx + dx * k, cy + dy * k + 5, r * k, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#ffffff";
        c.beginPath();
        c.arc(cx + dx * k, cy + dy * k, r * k, 0, Math.PI * 2);
        c.fill();
      }
    }
    // gulls
    c.strokeStyle = "rgba(40,60,90,0.7)";
    c.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      const x = rnd() * 1024;
      const y = 20 + rnd() * 90;
      c.beginPath();
      c.moveTo(x - 10, y);
      c.quadraticCurveTo(x - 5, y - 7, x, y);
      c.quadraticCurveTo(x + 5, y - 7, x + 10, y);
      c.stroke();
    }
    if (towers) {
      // the Kuwait Towers in a soft blue, like a painted backdrop
      const base = 250;
      const kx = 300 + rnd() * 420;
      c.fillStyle = "#4f86c6";
      const tower = (x: number, h: number, balls: [number, number][]) => {
        c.beginPath();
        c.moveTo(x - 7, base);
        c.lineTo(x - 2, base - h);
        c.lineTo(x + 2, base - h);
        c.lineTo(x + 7, base);
        c.closePath();
        c.fill();
        for (const [at, r] of balls) {
          c.beginPath();
          c.arc(x, base - h * at, r, 0, Math.PI * 2);
          c.fill();
        }
        c.fillStyle = "#3a6fb5";
        for (const [at, r] of balls) {
          c.beginPath();
          c.arc(x, base - h * at + r * 0.35, r * 0.75, 0, Math.PI);
          c.fill();
        }
        c.fillStyle = "#4f86c6";
      };
      tower(kx, 200, [[0.55, 30], [0.8, 16]]);
      tower(kx + 70, 150, [[0.6, 24]]);
      tower(kx - 55, 110, []);
    }
    // the wall's foot: a darker band
    c.fillStyle = "#d9a45c";
    c.fillRect(0, 240, 1024, 16);
  });
}

function sandTexture() {
  return canvas(256, 256, (c) => {
    c.fillStyle = "#f0c98a";
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const v = Math.random();
      c.fillStyle = v < 0.5 ? "rgba(200,150,90,0.18)" : v < 0.85 ? "rgba(255,235,200,0.25)" : "rgba(160,110,60,0.18)";
      c.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
  }, [24, 24]);
}

export function buildArena(scene: THREE.Scene) {
  // light: a warm sun high to one side, a sky / sand bounce
  scene.background = new THREE.Color(0x8fd0ff);
  scene.fog = new THREE.Fog(0x9fd6ff, 90, 220);
  scene.add(new THREE.HemisphereLight(0xe8f6ff, 0xd8a868, 1.25));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.0);
  sun.position.set(-30, 60, 10);
  scene.add(sun);

  // the floor: sand everywhere, the field a touch lighter, lane chalk every 8 m
  const W = RL_HALF_W + 3;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W * 2 + 4, FRONT - BACK + 4), new THREE.MeshLambertMaterial({ map: sandTexture() }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, 0, (FRONT + BACK) / 2);
  scene.add(ground);
  const chalk = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false });
  for (let z = 8; z < RL_LEN; z += 8) {
    const l = new THREE.Mesh(new THREE.PlaneGeometry(RL_HALF_W * 2, 0.12), chalk);
    l.rotation.x = -Math.PI / 2;
    l.position.set(0, 0.01, z);
    scene.add(l);
  }
  // the start line (white) and the finish line (red and white chequers)
  const start = new THREE.Mesh(new THREE.PlaneGeometry(RL_HALF_W * 2, 0.45), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  start.rotation.x = -Math.PI / 2;
  start.position.set(0, 0.015, 0);
  scene.add(start);
  const fin = new THREE.Mesh(
    new THREE.PlaneGeometry(RL_HALF_W * 2, 1.2),
    new THREE.MeshBasicMaterial({
      map: canvas(256, 16, (c) => {
        for (let x = 0; x < 32; x++)
          for (let y = 0; y < 2; y++) {
            c.fillStyle = (x + y) % 2 ? "#e8202f" : "#ffffff";
            c.fillRect(x * 8, y * 8, 8, 8);
          }
      }),
    }),
  );
  fin.rotation.x = -Math.PI / 2;
  fin.position.set(0, 0.015, RL_LEN + 0.6);
  scene.add(fin);
  // the safe zone past the line, a soft green
  const safe = new THREE.Mesh(new THREE.PlaneGeometry(RL_HALF_W * 2, 7), new THREE.MeshBasicMaterial({ color: 0x9be37a, transparent: true, opacity: 0.35, depthWrite: false }));
  safe.rotation.x = -Math.PI / 2;
  safe.position.set(0, 0.012, RL_LEN + 4.7);
  scene.add(safe);

  // the walls: mural inside, a wooden cap on top
  const walls: [number, number, number, number, boolean][] = [
    // x, z, length, rotation, towers
    [-W, (FRONT + BACK) / 2, FRONT - BACK, Math.PI / 2, true],
    [W, (FRONT + BACK) / 2, FRONT - BACK, -Math.PI / 2, true],
    [0, FRONT, W * 2, Math.PI, false],
    [0, BACK, W * 2, 0, false],
  ];
  walls.forEach(([x, z, len, rot, towers], i) => {
    const tex = muralTexture(towers, 7 + i * 31);
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(1, Math.round(len / 40)), 1);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(len, WALL_H), new THREE.MeshBasicMaterial({ map: tex }));
    wall.position.set(x, WALL_H / 2, z);
    wall.rotation.y = rot;
    scene.add(wall);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(len + 1, 0.6, 0.8), toon(0xc98b4a));
    cap.position.set(x, WALL_H + 0.3, z);
    cap.rotation.y = rot;
    scene.add(cap);
  });

  // bunting along the side walls
  const bunting: THREE.InstancedMesh[] = [];
  const flagGeo = new THREE.BufferGeometry();
  flagGeo.setAttribute("position", new THREE.Float32BufferAttribute([-0.45, 0, 0, 0.45, 0, 0, 0, -0.9, 0], 3));
  flagGeo.computeVertexNormals();
  const cols = [0xe8493d, 0xffd23f, 0x2f8cff, 0x36c26b, 0xffffff];
  for (const side of [-1, 1]) {
    const n = Math.floor((FRONT - BACK) / 1.2);
    const im = new THREE.InstancedMesh(flagGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), n);
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const z = BACK + i * 1.2 + 0.6;
      m.makeRotationY(Math.PI / 2);
      m.setPosition(side * (W - 0.2), WALL_H - 0.4 - Math.sin((i % 10) / 10 * Math.PI) * 0.8, z);
      im.setMatrixAt(i, m);
      im.setColorAt(i, new THREE.Color(cols[i % cols.length]));
    }
    scene.add(im);
    bunting.push(im);
  }

  // a big palm behind the doll, and two smaller ones in the corners
  const palm = (x: number, z: number, k: number) => {
    const g = new THREE.Group();
    const bark = toon(0x8a5a2b);
    for (let i = 0; i < 10; i++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.32 - i * 0.012, 0.36 - i * 0.012, 1.25, 10), bark);
      seg.position.set(Math.sin(i * 0.25) * 0.35, 0.6 + i * 1.2, 0);
      seg.rotation.z = -0.04;
      g.add(seg);
    }
    const leaf = toon(0x2f9e4f);
    const top = new THREE.Vector3(Math.sin(9 * 0.25) * 0.35, 12.4, 0);
    for (let i = 0; i < 9; i++) {
      const fr = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), leaf);
      fr.scale.set(3.2, 0.14, 0.75);
      const a = (i / 9) * Math.PI * 2;
      fr.position.set(top.x + Math.cos(a) * 2.6, top.y - 0.7, top.z + Math.sin(a) * 2.6);
      fr.rotation.set(0, -a, -0.45);
      outline(fr, 1.04);
      g.add(fr);
    }
    const dates = toon(0xb5651d);
    for (let i = 0; i < 6; i++) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), dates);
      const a = (i / 6) * Math.PI * 2;
      d.position.set(top.x + Math.cos(a) * 0.45, top.y - 0.9, top.z + Math.sin(a) * 0.45);
      g.add(d);
    }
    g.position.set(x, 0, z);
    g.scale.setScalar(k);
    scene.add(g);
  };
  palm(5, RL_LEN + 13, 1.15);
  palm(-W + 2.2, FRONT - 2.2, 0.8);
  palm(W - 2.2, FRONT - 2.2, 0.8);

  // signs over the start: the game's name
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 2.2),
    new THREE.MeshBasicMaterial({
      map: canvas(512, 112, (c) => {
        c.fillStyle = "#fffdf6";
        c.fillRect(0, 0, 512, 112);
        c.strokeStyle = "#1b1440";
        c.lineWidth = 10;
        c.strokeRect(5, 5, 502, 102);
        c.fillStyle = "#e8202f";
        c.font = "900 50px 'Noto Kufi Arabic', Tahoma, sans-serif";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText("ضوء أحمر · ضوء أخضر", 256, 62);
      }),
    }),
  );
  sign.position.set(-RL_HALF_W + 7, WALL_H - 2.6, FRONT - 0.3);
  sign.rotation.y = Math.PI;
  scene.add(sign);

  return {
    sun,
    tick(t: number) {
      // the bunting sways a little
      bunting.forEach((im, k) => (im.rotation.z = Math.sin(t * 1.3 + k) * 0.004));
    },
  };
}
export const ARENA = { WALL_H, BACK, FRONT };

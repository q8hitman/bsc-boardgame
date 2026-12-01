import * as THREE from "three";
import {
  HALL_DISC, HALL_ROOM_R, HALL_ROOMS, HALL_WALL, HALL_X, hallRoom, MG_TURN, RING_R0, ringRadius, type RlState,
} from "../../../shared/redlight";

/** The hall of the later games («الدوامة», «الحلبة»), our own look: a round fairground hall in candy colours, a
 *  carousel floor in the middle under a striped canopy, eight numbered doors round the wall with a pad in front of
 *  each. For the final the floor round the ring floods (blue water) and the ring itself shrinks. It stands at
 *  (HALL_X, 0), far from the red light field (hidden by the fog). */

const canvasTex = (w: number, h: number, paint: (c: CanvasRenderingContext2D) => void, repeat?: [number, number]) => {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  paint(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
};

const ROOM_COLORS = [0xff6f91, 0xffc93c, 0x4fd1c5, 0x9b8cff, 0xff9f43, 0x6bcb77, 0x4d96ff, 0xf78fb3];
const AR = (n: number) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[+d]);

export function buildHall(scene: THREE.Scene) {
  const g = new THREE.Group();
  g.position.set(HALL_X, 0, 0);
  scene.add(g);

  // the floor: soft tiles
  const floorMat = new THREE.MeshLambertMaterial({
    map: canvasTex(128, 128, (c) => {
      c.fillStyle = "#ffe9d6";
      c.fillRect(0, 0, 128, 128);
      c.fillStyle = "#ffd7c2";
      c.fillRect(0, 0, 64, 64);
      c.fillRect(64, 64, 64, 64);
      c.strokeStyle = "rgba(170,110,90,0.25)";
      c.lineWidth = 2;
      c.strokeRect(0, 0, 128, 128);
    }, [14, 14]),
  });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(HALL_WALL + 1.5, 64), floorMat);
  floor.rotation.x = -Math.PI / 2;
  g.add(floor);
  // the water of the final (under the floor until then)
  const waterTex = canvasTex(128, 128, (c) => {
    const gr = c.createLinearGradient(0, 0, 128, 128);
    gr.addColorStop(0, "#1f8fd6");
    gr.addColorStop(1, "#38b6ff");
    c.fillStyle = gr;
    c.fillRect(0, 0, 128, 128);
    c.strokeStyle = "rgba(255,255,255,0.35)";
    c.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      c.beginPath();
      c.arc(20 + i * 22, 30 + (i % 3) * 30, 10, 0.2, 2.2);
      c.stroke();
    }
  }, [10, 10]);
  const water = new THREE.Mesh(new THREE.CircleGeometry(HALL_WALL + 1.5, 64), new THREE.MeshBasicMaterial({ map: waterTex }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.01;
  water.visible = false;
  g.add(water);

  // the carousel floor: wedges in two colours, a rim of lights, a pole and a striped canopy
  const wedges = canvasTex(512, 512, (c) => {
    const n = 16;
    for (let i = 0; i < n; i++) {
      c.fillStyle = i % 2 ? "#2ec4b6" : "#fff3e0";
      c.beginPath();
      c.moveTo(256, 256);
      c.arc(256, 256, 256, (i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2);
      c.fill();
    }
    c.fillStyle = "#ff6f91";
    c.beginPath();
    c.arc(256, 256, 40, 0, Math.PI * 2);
    c.fill();
  });
  const disc = new THREE.Group();
  g.add(disc);
  const discTop = new THREE.Mesh(new THREE.CylinderGeometry(HALL_DISC, HALL_DISC, 0.25, 64), [
    new THREE.MeshLambertMaterial({ color: 0xd9486e }),
    new THREE.MeshLambertMaterial({ map: wedges }),
    new THREE.MeshLambertMaterial({ color: 0xd9486e }),
  ]);
  discTop.position.y = 0.06;
  disc.add(discTop);
  const bulbs: THREE.Mesh[] = [];
  const bulbGeo = new THREE.SphereGeometry(0.12, 8, 6);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const b = new THREE.Mesh(bulbGeo, new THREE.MeshBasicMaterial({ color: 0xfff1a8 }));
    b.position.set(Math.sin(a) * (HALL_DISC - 0.2), 0.22, Math.cos(a) * (HALL_DISC - 0.2));
    disc.add(b);
    bulbs.push(b);
  }
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 9, 16), new THREE.MeshLambertMaterial({ color: 0xffd166 }));
  pole.position.y = 4.5;
  disc.add(pole);
  const canopyTex = canvasTex(256, 64, (c) => {
    for (let i = 0; i < 16; i++) {
      c.fillStyle = i % 2 ? "#ff6f91" : "#fff3e0";
      c.fillRect(i * 16, 0, 16, 64);
    }
  });
  const canopy = new THREE.Mesh(new THREE.ConeGeometry(4.5, 2.4, 16, 1, true), new THREE.MeshLambertMaterial({ map: canopyTex, side: THREE.DoubleSide }));
  canopy.position.y = 9.6;
  disc.add(canopy);

  // the ring of the final: the same carousel top, scaled to the ring, with a red-and-white edge
  const edge = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 6, 64), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  edge.rotation.x = Math.PI / 2;
  edge.position.y = 0.2;
  edge.visible = false;
  g.add(edge);

  // the wall: candy stripes with a band of lights
  const wallTex = canvasTex(512, 128, (c) => {
    for (let i = 0; i < 32; i++) {
      c.fillStyle = i % 2 ? "#9b8cff" : "#c7bfff";
      c.fillRect(i * 16, 0, 16, 128);
    }
    c.fillStyle = "#5a4bd1";
    c.fillRect(0, 100, 512, 28);
    for (let i = 0; i < 32; i++) {
      c.fillStyle = "#fff1a8";
      c.beginPath();
      c.arc(8 + i * 16, 114, 4, 0, Math.PI * 2);
      c.fill();
    }
  }, [4, 1]);
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(HALL_WALL + 1, HALL_WALL + 1, 8, 64, 1, true), new THREE.MeshLambertMaterial({ map: wallTex, side: THREE.BackSide }));
  wall.position.y = 4;
  g.add(wall);

  // the rooms: a pad on the floor, a door in the wall with its number, a live count over the pad
  const rooms = [...Array(HALL_ROOMS).keys()].map((i) => {
    const c = hallRoom(i);
    const col = ROOM_COLORS[i % ROOM_COLORS.length];
    const pad = new THREE.Mesh(new THREE.CircleGeometry(HALL_ROOM_R, 32), new THREE.MeshBasicMaterial({ color: 0x9a9aa8, transparent: true, opacity: 0.85 }));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(c.x - HALL_X, 0.03, c.z);
    g.add(pad);
    const ring = new THREE.Mesh(new THREE.RingGeometry(HALL_ROOM_R - 0.18, HALL_ROOM_R, 40), new THREE.MeshBasicMaterial({ color: col }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(c.x - HALL_X, 0.04, c.z);
    g.add(ring);
    // the door: a frame in the room's colour and a panel that slides up when it opens
    const door = new THREE.Group();
    const at = HALL_WALL + 0.9;
    door.position.set(Math.sin(c.a) * at, 0, Math.cos(c.a) * at);
    door.rotation.y = c.a + Math.PI;
    const fm = new THREE.MeshLambertMaterial({ color: col });
    const postL = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4, 0.4), fm);
    postL.position.set(-1.6, 2, 0);
    const postR = postL.clone();
    postR.position.x = 1.6;
    const top = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.5, 0.4), fm);
    top.position.y = 4.1;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.8, 0.15), new THREE.MeshLambertMaterial({ color: 0x5b5470 }));
    panel.position.y = 1.9;
    const dark = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 3.8), new THREE.MeshBasicMaterial({ color: 0x241c3a }));
    dark.position.set(0, 1.9, 0.12);
    door.add(postL, postR, top, dark, panel);
    // the room number on the lintel
    const num = new THREE.Sprite(new THREE.SpriteMaterial({
      map: canvasTex(64, 64, (k) => {
        k.fillStyle = "#ffffff";
        k.beginPath();
        k.arc(32, 32, 28, 0, Math.PI * 2);
        k.fill();
        k.fillStyle = "#" + col.toString(16).padStart(6, "0");
        k.font = "900 40px Tahoma, sans-serif";
        k.textAlign = "center";
        k.textBaseline = "middle";
        k.fillText(AR(i + 1), 32, 35);
      }),
    }));
    num.scale.set(1, 1, 1);
    num.position.set(0, 5, 0);
    door.add(num);
    g.add(door);
    // the live count (redrawn only when it changes)
    const cv = document.createElement("canvas");
    cv.width = 128;
    cv.height = 64;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const count = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    count.scale.set(2.2, 1.1, 1);
    count.position.set(c.x - HALL_X, 3.6, c.z);
    count.renderOrder = 9;
    count.visible = false;
    g.add(count);
    return { pad, ring, panel, count, cv, tex, last: "" };
  });

  let spin = 0;
  return {
    /** clock (s), dt (s), the state, server time, and how many ducks stand on each room's pad */
    tick(clock: number, dt: number, st: RlState, now: number, counts: number[]) {
      const mg = st.mingle;
      const ring = st.game === "ring";
      if (st.game === "mingle" && mg?.phase === "spin" && st.stage === "play") spin += MG_TURN * dt;
      disc.rotation.y = spin;
      // the bulbs chase round while the music plays, all on when it stops
      const chase = st.game === "mingle" && mg?.phase === "spin";
      bulbs.forEach((b, i) => ((b.material as THREE.MeshBasicMaterial).color.setHex(!chase || (i + Math.floor(clock * 8)) % 3 ? 0xfff1a8 : 0xff6f91)));
      // the final: the ring shrinks over the water
      const R = ring ? (st.ring ? ringRadius(st.ring, now) : RING_R0) : HALL_DISC;
      const k = R / HALL_DISC;
      discTop.scale.set(k, 1, k);
      bulbs.forEach((b) => (b.visible = !ring));
      pole.visible = canopy.visible = !ring;
      water.visible = ring;
      floor.visible = !ring;
      edge.visible = ring;
      edge.scale.setScalar(R);
      (edge.material as THREE.MeshBasicMaterial).color.setHex(Math.floor(clock * 4) % 2 ? 0xffffff : 0xff4060);
      for (const w of [waterTex]) w.offset.set(clock * 0.03, clock * 0.02);
      rooms.forEach((r, i) => {
        r.pad.visible = r.ring.visible = !ring;
        const open = !ring && !!mg && mg.phase !== "spin" && mg.open.includes(i);
        const shut = !mg || mg.phase === "spin" || !mg.open.includes(i) || mg.phase === "lock";
        // the door panel slides up while the room is open for business
        const want = shut ? 1.9 : 5.9;
        r.panel.position.y += (want - r.panel.position.y) * Math.min(1, dt * 8);
        const n = counts[i] ?? 0;
        const call = mg?.call ?? 0;
        const pm = r.pad.material as THREE.MeshBasicMaterial;
        if (!open) pm.color.setHex(0x9a9aa8);
        else if (n === call) pm.color.setHex(0x6bdb77);
        else if (n > call) pm.color.setHex(0xff5a5a);
        else pm.color.setHex(Math.floor(clock * 4) % 2 ? 0xfff1a8 : 0xffd166);
        r.count.visible = open;
        const label = open ? `${AR(n)}/${AR(call)}` : "";
        if (open && label !== r.last) {
          r.last = label;
          const c = r.cv.getContext("2d")!;
          c.clearRect(0, 0, 128, 64);
          c.fillStyle = n === call ? "#2e9e48" : n > call ? "#d63031" : "rgba(27,20,64,0.85)";
          c.beginPath();
          c.roundRect(6, 6, 116, 52, 18);
          c.fill();
          c.fillStyle = "#ffffff";
          c.font = "900 36px Tahoma, sans-serif";
          c.textAlign = "center";
          c.textBaseline = "middle";
          c.fillText(label, 64, 34);
          r.tex.needsUpdate = true;
        }
      });
    },
  };
}

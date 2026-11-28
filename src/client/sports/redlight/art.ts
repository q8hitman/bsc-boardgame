/** Hand-drawn (canvas) art for «وقف يا بط!»: the giant duck doll, the painted wall at the far side of the field and
 *  a palm. Our own designs: a big rubber-duck girl in a blue-and-white striped dress with a sadu belt and a red bow
 *  (not the doll from the show), a Kuwaiti sky mural with the Kuwait Towers. */

type C = CanvasRenderingContext2D;

/** The doll, feet at (x, y), `h` px tall. facing: 0 = its back to the field (singing), 1 = facing the field.
 *  In between it turns (squashed sideways, front shown past halfway). Watching: the eyes glow and scan. */
export function drawDoll(c: C, x: number, y: number, h: number, facing: number, watching: boolean, now: number) {
  const front = facing >= 0.5;
  const squash = Math.max(0.08, Math.abs(Math.cos(Math.PI * facing)));
  c.save();
  c.translate(x, y);
  // a pedestal it stands on
  c.fillStyle = "#c98b4a";
  c.fillRect(-h * 0.3, -h * 0.05, h * 0.6, h * 0.05);
  c.fillStyle = "#a86d33";
  c.fillRect(-h * 0.3, -h * 0.012, h * 0.6, h * 0.012);
  c.translate(0, -h * 0.05);
  // a gentle sway while it sings
  if (!front) c.rotate(Math.sin(now / 260) * 0.03);
  c.scale(squash, 1);
  const H = h * 0.95;
  // legs and webbed feet
  c.fillStyle = "#ff9a1f";
  for (const sd of [-1, 1]) {
    c.fillRect(sd * H * 0.07 - H * 0.03, -H * 0.2, H * 0.06, H * 0.2);
    c.beginPath();
    c.moveTo(sd * H * 0.07 - H * 0.07, 0);
    c.lineTo(sd * H * 0.07 + H * 0.07, 0);
    c.lineTo(sd * H * 0.07, -H * 0.04);
    c.closePath();
    c.fill();
  }
  // the dress: A-line, blue and white stripes
  c.save();
  c.beginPath();
  c.moveTo(-H * 0.12, -H * 0.56);
  c.lineTo(H * 0.12, -H * 0.56);
  c.lineTo(H * 0.21, -H * 0.19);
  c.lineTo(-H * 0.21, -H * 0.19);
  c.closePath();
  c.fillStyle = "#ffffff";
  c.fill();
  c.clip();
  c.fillStyle = "#2f6fd6";
  for (let i = -6; i <= 6; i += 2) c.fillRect(i * H * 0.035, -H * 0.6, H * 0.035, H * 0.45);
  c.restore();
  c.strokeStyle = "#1b1440";
  c.lineWidth = Math.max(1.5, H * 0.008);
  c.beginPath();
  c.moveTo(-H * 0.12, -H * 0.56);
  c.lineTo(H * 0.12, -H * 0.56);
  c.lineTo(H * 0.21, -H * 0.19);
  c.lineTo(-H * 0.21, -H * 0.19);
  c.closePath();
  c.stroke();
  // a sadu belt (red, black, white triangles)
  const by = -H * 0.47;
  c.fillStyle = "#8b1e2d";
  c.fillRect(-H * 0.145, by, H * 0.29, H * 0.045);
  c.fillStyle = "#ffffff";
  for (let i = 0; i < 7; i++) {
    const bx = -H * 0.145 + (i + 0.5) * (H * 0.29 / 7);
    c.beginPath();
    c.moveTo(bx - H * 0.016, by + H * 0.04);
    c.lineTo(bx, by + H * 0.006);
    c.lineTo(bx + H * 0.016, by + H * 0.04);
    c.closePath();
    c.fill();
  }
  c.fillStyle = "#1b1440";
  c.fillRect(-H * 0.145, by + H * 0.04, H * 0.29, H * 0.006);
  // wings at the sides
  c.fillStyle = "#ffd23f";
  for (const sd of [-1, 1]) {
    c.beginPath();
    c.ellipse(sd * H * 0.15, -H * 0.45, H * 0.05, H * 0.11, sd * 0.35, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }
  // the neck and the big head
  c.fillStyle = "#ffd23f";
  c.fillRect(-H * 0.06, -H * 0.63, H * 0.12, H * 0.09);
  const hy = -H * 0.77;
  const hr = H * 0.2;
  c.beginPath();
  c.arc(0, hy, hr, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  if (front) {
    // cheeks
    c.fillStyle = "rgba(255,110,150,0.45)";
    for (const sd of [-1, 1]) {
      c.beginPath();
      c.ellipse(sd * hr * 0.6, hy + hr * 0.25, hr * 0.17, hr * 0.1, 0, 0, Math.PI * 2);
      c.fill();
    }
    // big eyes: they glow red and look around while it watches
    const look = watching ? Math.sin(now / 340) * hr * 0.08 : 0;
    for (const sd of [-1, 1]) {
      c.fillStyle = "#ffffff";
      c.beginPath();
      c.ellipse(sd * hr * 0.38, hy - hr * 0.12, hr * 0.22, hr * 0.27, 0, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.fillStyle = watching ? "#e8202f" : "#1b1440";
      c.beginPath();
      c.arc(sd * hr * 0.38 + look, hy - hr * 0.08, hr * 0.12, 0, Math.PI * 2);
      c.fill();
      if (watching) {
        c.fillStyle = `rgba(255,60,70,${0.25 + 0.2 * Math.sin(now / 90)})`;
        c.beginPath();
        c.arc(sd * hr * 0.38 + look, hy - hr * 0.08, hr * 0.3, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = "#ffffff";
      c.beginPath();
      c.arc(sd * hr * 0.38 + look + hr * 0.04, hy - hr * 0.13, hr * 0.04, 0, Math.PI * 2);
      c.fill();
    }
    // the bill
    c.fillStyle = "#ff8a1e";
    c.beginPath();
    c.ellipse(0, hy + hr * 0.42, hr * 0.42, hr * 0.17, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.strokeStyle = "rgba(27,20,64,0.6)";
    c.beginPath();
    c.moveTo(-hr * 0.3, hy + hr * 0.42);
    c.lineTo(hr * 0.3, hy + hr * 0.42);
    c.stroke();
  } else {
    // from behind: a curl of feathers at the back of the head
    c.strokeStyle = "#e6b800";
    c.lineWidth = Math.max(1.5, H * 0.01);
    c.beginPath();
    c.arc(0, hy + hr * 0.3, hr * 0.25, Math.PI * 0.1, Math.PI * 1.6);
    c.stroke();
  }
  // the red bow on top (both sides)
  c.fillStyle = "#e8202f";
  c.strokeStyle = "#1b1440";
  c.lineWidth = Math.max(1.5, H * 0.008);
  const ty = hy - hr * 0.95;
  for (const sd of [-1, 1]) {
    c.beginPath();
    c.moveTo(0, ty);
    c.lineTo(sd * hr * 0.55, ty - hr * 0.3);
    c.lineTo(sd * hr * 0.55, ty + hr * 0.25);
    c.closePath();
    c.fill();
    c.stroke();
  }
  c.beginPath();
  c.arc(0, ty, hr * 0.12, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  c.restore();
}

/** The far wall: a painted Kuwaiti sky (sun, clouds, gulls, the Kuwait Towers) with bunting along the top. */
export function drawWall(c: C, x: number, y: number, w: number, h: number, s: number, now: number) {
  if (h <= 0) return;
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, "#7fc8ff");
  g.addColorStop(1, "#cdeeff");
  c.fillStyle = g;
  c.fillRect(x, y, w, h);
  // sun
  c.fillStyle = "#ffe27a";
  c.beginPath();
  c.arc(x + w * 0.18, y + h * 0.35, s * 3, 0, Math.PI * 2);
  c.fill();
  // clouds drift slowly
  c.fillStyle = "rgba(255,255,255,0.9)";
  for (let i = 0; i < 6; i++) {
    const cx = x + ((i * 0.19 * w + now * 0.004 * s) % w);
    const cy = y + h * (0.2 + (i % 3) * 0.12);
    for (const [dx, r] of [[0, 1.4], [1.4, 1.1], [-1.3, 1], [0.6, 0.9]]) {
      c.beginPath();
      c.arc(cx + dx * s, cy, r * s, 0, Math.PI * 2);
      c.fill();
    }
  }
  // the Kuwait Towers, painted
  const kx = x + w * 0.62;
  const base = y + h - s * 1.2;
  c.fillStyle = "#3a6fb5";
  const tower = (tx: number, th: number, balls: [number, number][]) => {
    c.beginPath();
    c.moveTo(tx - s * 0.18, base);
    c.lineTo(tx - s * 0.05, base - th);
    c.lineTo(tx + s * 0.05, base - th);
    c.lineTo(tx + s * 0.18, base);
    c.closePath();
    c.fill();
    for (const [at, r] of balls) {
      c.beginPath();
      c.arc(tx, base - th * at, r * s, 0, Math.PI * 2);
      c.fill();
    }
  };
  tower(kx, s * 9, [[0.55, 1.1], [0.78, 0.6]]);
  tower(kx + s * 2.6, s * 6.5, [[0.6, 0.85]]);
  tower(kx - s * 2, s * 4.5, []);
  // gulls
  c.strokeStyle = "rgba(40,60,90,0.7)";
  c.lineWidth = Math.max(1, s * 0.12);
  for (let i = 0; i < 4; i++) {
    const gx = x + ((i * 0.27 * w + now * 0.01 * s * (1 + i * 0.2)) % w);
    const gy = y + h * (0.15 + i * 0.07) + Math.sin(now / 400 + i) * s * 0.3;
    c.beginPath();
    c.moveTo(gx - s * 0.5, gy);
    c.quadraticCurveTo(gx - s * 0.25, gy - s * 0.3, gx, gy);
    c.quadraticCurveTo(gx + s * 0.25, gy - s * 0.3, gx + s * 0.5, gy);
    c.stroke();
  }
  // bunting
  const cols = ["#e8493d", "#ffd23f", "#2f8cff", "#36c26b", "#ffffff"];
  const step = s * 2.2;
  for (let i = 0, bx = x; bx < x + w; i++, bx += step) {
    c.fillStyle = cols[i % cols.length];
    c.beginPath();
    c.moveTo(bx, y + s * 0.4);
    c.lineTo(bx + step * 0.9, y + s * 0.4);
    c.lineTo(bx + step * 0.45, y + s * 1.6);
    c.closePath();
    c.fill();
  }
  // the wall's foot
  c.fillStyle = "#d9a45c";
  c.fillRect(x, y + h - s * 0.6, w, s * 0.6);
}

/** a palm tree, trunk foot at (x, y) */
export function drawPalm(c: C, x: number, y: number, s: number, now: number) {
  c.save();
  c.translate(x, y);
  c.fillStyle = "#8a5a2b";
  for (let i = 0; i < 9; i++) {
    const w = s * (0.9 - i * 0.04);
    c.fillRect(-w / 2 + Math.sin(i * 0.4) * s * 0.3, -i * s * 1.3 - s * 1.3, w, s * 1.2);
  }
  const top = -9 * s * 1.3;
  c.translate(Math.sin(8 * 0.4) * s * 0.3, top);
  c.fillStyle = "#2f9e4f";
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + Math.sin(now / 900 + i) * 0.05;
    c.save();
    c.rotate(a);
    c.beginPath();
    c.ellipse(s * 3, 0, s * 3.2, s * 0.7, 0.25, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  c.restore();
}

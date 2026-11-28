/** The survival show's ducks on a flat floor: free movement with a stick, a push (دز), a grab (مسكة) that slows and
 *  drags whoever you catch, a jump, and ducks bumping into each other. Pure and deterministic given the inputs, so
 *  the server (and the in-browser server of one-device play) steps it the same way. World: metres, x across,
 *  z forward, y up; facing 0 = towards +z. */

export interface ShowInput {
  /** wanted direction in world space (x, z), length <= 1 */
  x: number;
  z: number;
  push: boolean;
  grab: boolean;
  jump: boolean;
}
export const NO_INPUT: ShowInput = { x: 0, z: 0, push: false, grab: false, jump: false };

export interface Body {
  id: string;
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  vy: number;
  face: number;
  /** seconds left knocked about by a push (no control) */
  stun: number;
  pushCd: number;
  /** seconds since the last push (for the arms animation), large = none */
  pushT: number;
  grabCd: number;
  /** who this duck is holding, and for how much longer */
  grabbing?: string;
  grabLeft: number;
  /** who is holding this duck */
  grabbedBy?: string;
  /** the jump button must be let go before the next jump */
  jumpHeld: boolean;
  /** off the field for good (caught, or across the line and parked): not simulated */
  frozen: boolean;
}

export const SB = {
  R: 0.42,
  SPEED: 5.2,
  ACCEL: 11,
  /** how fast a duck slows down with nothing pressed (per second) */
  FRICTION: 9,
  PUSH_RANGE: 1.75,
  /** cos of half the push cone in front */
  PUSH_CONE: Math.cos((60 * Math.PI) / 180),
  PUSH_V: 8.2,
  PUSH_STUN: 0.55,
  PUSH_CD: 0.85,
  GRAB_RANGE: 1.35,
  GRAB_TIME: 2.2,
  GRAB_CD: 1.8,
  /** a grabbing duck runs at this share of its speed, a grabbed one fights back with this share */
  GRAB_SLOW: 0.6,
  GRABBED_POWER: 0.25,
  JUMP_V: 6.4,
  G: 21,
};

export type BodyEvent = ["push", string, string] | ["whiff", string] | ["grab", string, string] | ["free", string, string] | ["jump", string] | ["land", string] | ["bump", string, string];

export function newBody(id: string, x: number, z: number, face = 0): Body {
  return { id, x, z, y: 0, vx: 0, vz: 0, vy: 0, face, stun: 0, pushCd: 0, pushT: 9, grabCd: 0, grabLeft: 0, jumpHeld: false, frozen: false };
}

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const angTo = (from: number, to: number) => {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** One step for every duck. `bounds(b)` gives the box a duck must stay in (it can differ per duck). */
export function stepBodies(bodies: Body[], input: (id: string) => ShowInput, dt: number, bounds: (b: Body) => Bounds, ev: (e: BodyEvent) => void) {
  const live = bodies.filter((b) => !b.frozen);
  const byId = new Map(live.map((b) => [b.id, b]));
  for (const b of live) {
    const inp = input(b.id);
    b.pushCd = Math.max(0, b.pushCd - dt);
    b.grabCd = Math.max(0, b.grabCd - dt);
    b.pushT += dt;
    b.stun = Math.max(0, b.stun - dt);
    // ---- the stick: speed towards the wanted direction (none while knocked about)
    let mx = inp.x;
    let mz = inp.z;
    const m = Math.hypot(mx, mz);
    if (m > 1) {
      mx /= m;
      mz /= m;
    }
    const held = b.grabbedBy ? byId.get(b.grabbedBy) : undefined;
    if (b.grabbedBy && !held) b.grabbedBy = undefined;
    let power = b.stun > 0 ? 0 : b.grabbing ? SB.GRAB_SLOW : held ? SB.GRABBED_POWER : 1;
    if (b.y > 0.05) power *= 0.6; // less control in the air
    const want = Math.min(1, Math.hypot(mx, mz)) * power;
    if (want > 0.05) {
      const tx = mx * SB.SPEED * power;
      const tz = mz * SB.SPEED * power;
      const k = Math.min(1, SB.ACCEL * dt);
      b.vx += (tx - b.vx) * k;
      b.vz += (tz - b.vz) * k;
      // turn to face where it's going (quickly)
      b.face += angTo(b.face, Math.atan2(mx, mz)) * Math.min(1, dt * 14);
    } else {
      const k = Math.max(0, 1 - (b.stun > 0 ? 3 : SB.FRICTION) * dt);
      b.vx *= k;
      b.vz *= k;
      if (Math.hypot(b.vx, b.vz) < 0.05) b.vx = b.vz = 0;
    }
    // ---- jump
    if (inp.jump && !b.jumpHeld && b.y <= 0.001 && b.stun <= 0) {
      b.vy = SB.JUMP_V;
      ev(["jump", b.id]);
      // jumping shakes off whoever holds you
      if (held) release(held, b, ev);
    }
    b.jumpHeld = inp.jump;
    // ---- push: everybody in a cone in front gets knocked forward
    if (inp.push && b.pushCd <= 0 && b.stun <= 0) {
      b.pushCd = SB.PUSH_CD;
      b.pushT = 0;
      const fx = Math.sin(b.face);
      const fz = Math.cos(b.face);
      let hit = false;
      for (const o of live) {
        if (o === b) continue;
        const dx = o.x - b.x;
        const dz = o.z - b.z;
        const d = Math.hypot(dx, dz);
        if (d > SB.PUSH_RANGE || d < 1e-4 || Math.abs(o.y - b.y) > 1.2) continue;
        if ((dx * fx + dz * fz) / d < SB.PUSH_CONE) continue;
        // a duck you are holding gets thrown harder
        const k = b.grabbing === o.id ? 1.35 : 1;
        o.vx = fx * SB.PUSH_V * k + (dx / d) * 1.5;
        o.vz = fz * SB.PUSH_V * k + (dz / d) * 1.5;
        o.vy = Math.max(o.vy, 2.2);
        o.stun = SB.PUSH_STUN;
        if (b.grabbing === o.id) release(b, o, ev);
        if (o.grabbing) {
          const g = byId.get(o.grabbing);
          if (g) release(o, g, ev);
        }
        hit = true;
        ev(["push", b.id, o.id]);
      }
      if (!hit) ev(["whiff", b.id]);
      // (no kick back: a duck standing still can shove its neighbour while the doll watches, and stay still)
    }
    // ---- grab: the nearest duck just in front, if nobody holds it
    if (inp.grab && !b.grabbing && b.grabCd <= 0 && b.stun <= 0 && !held) {
      const fx = Math.sin(b.face);
      const fz = Math.cos(b.face);
      let best: Body | undefined;
      let bd = SB.GRAB_RANGE;
      for (const o of live) {
        if (o === b || o.grabbedBy || o.grabbing === b.id) continue;
        const dx = o.x - b.x;
        const dz = o.z - b.z;
        const d = Math.hypot(dx, dz);
        if (d > bd || d < 1e-4 || (dx * fx + dz * fz) / d < 0.2) continue;
        best = o;
        bd = d;
      }
      if (best) {
        b.grabbing = best.id;
        b.grabLeft = SB.GRAB_TIME;
        best.grabbedBy = b.id;
        ev(["grab", b.id, best.id]);
      }
    }
    if (b.grabbing) {
      const o = byId.get(b.grabbing);
      b.grabLeft -= dt;
      if (!o || b.grabLeft <= 0 || !inp.grab || b.stun > 0) {
        if (o) release(b, o, ev);
        else b.grabbing = undefined;
      }
    }
  }
  // ---- held ducks are pulled to just in front of whoever holds them
  for (const b of live) {
    if (!b.grabbing) continue;
    const o = byId.get(b.grabbing);
    if (!o) continue;
    const hx = b.x + Math.sin(b.face) * (SB.R * 2.1);
    const hz = b.z + Math.cos(b.face) * (SB.R * 2.1);
    const k = Math.min(1, dt * 10);
    o.vx += ((hx - o.x) / Math.max(dt, 1e-3) - o.vx) * k * 0.5;
    o.vz += ((hz - o.z) / Math.max(dt, 1e-3) - o.vz) * k * 0.5;
  }
  // ---- move, fall, land, stay inside the field
  for (const b of live) {
    b.x += b.vx * dt;
    b.z += b.vz * dt;
    if (b.y > 0 || b.vy > 0) {
      b.vy -= SB.G * dt;
      b.y += b.vy * dt;
      if (b.y <= 0) {
        b.y = 0;
        if (b.vy < -4) ev(["land", b.id]);
        b.vy = 0;
      }
    }
    const bb = bounds(b);
    if (b.x < bb.minX + SB.R) (b.x = bb.minX + SB.R), (b.vx = Math.abs(b.vx) * 0.3);
    if (b.x > bb.maxX - SB.R) (b.x = bb.maxX - SB.R), (b.vx = -Math.abs(b.vx) * 0.3);
    if (b.z < bb.minZ + SB.R) (b.z = bb.minZ + SB.R), (b.vz = Math.abs(b.vz) * 0.3);
    if (b.z > bb.maxZ - SB.R) (b.z = bb.maxZ - SB.R), (b.vz = -Math.abs(b.vz) * 0.3);
  }
  // ---- ducks bump each other apart (soft, both ways)
  for (let i = 0; i < live.length; i++) {
    const a = live[i];
    for (let j = i + 1; j < live.length; j++) {
      const c = live[j];
      if (a.grabbing === c.id || c.grabbing === a.id) continue;
      const dx = c.x - a.x;
      const dz = c.z - a.z;
      const d2 = dx * dx + dz * dz;
      const min = SB.R * 2;
      if (d2 >= min * min || d2 < 1e-8 || Math.abs(a.y - c.y) > 0.9) continue;
      const d = Math.sqrt(d2);
      const push = (min - d) / 2;
      const nx = dx / d;
      const nz = dz / d;
      a.x -= nx * push;
      a.z -= nz * push;
      c.x += nx * push;
      c.z += nz * push;
      // trade a bit of momentum along the line between them (a running duck shoves a standing one)
      const rel = (c.vx - a.vx) * nx + (c.vz - a.vz) * nz;
      if (rel < 0) {
        const imp = -rel * 0.5;
        a.vx -= nx * imp;
        a.vz -= nz * imp;
        c.vx += nx * imp;
        c.vz += nz * imp;
        if (imp > 2.5) ev(["bump", a.id, c.id]);
      }
    }
  }
}

function release(holder: Body, held: Body, ev: (e: BodyEvent) => void) {
  holder.grabbing = undefined;
  holder.grabLeft = 0;
  holder.grabCd = SB.GRAB_CD;
  held.grabbedBy = undefined;
  ev(["free", holder.id, held.id]);
}

/** how fast a duck is moving right now (on the ground plus up / down): what the doll sees */
export const motionOf = (b: Body) => Math.hypot(b.vx, b.vz) + (b.y > 0.03 ? Math.abs(b.vy) : 0);

/** frame flags for the views */
export const BF = { RUN: 1, STUN: 2, GRAB: 4, HELD: 8, PUSH: 16, AIR: 32 };
export function flagsOf(b: Body) {
  return (
    (Math.hypot(b.vx, b.vz) > 0.6 ? BF.RUN : 0) |
    (b.stun > 0 ? BF.STUN : 0) |
    (b.grabbing ? BF.GRAB : 0) |
    (b.grabbedBy ? BF.HELD : 0) |
    (b.pushT < 0.28 ? BF.PUSH : 0) |
    (b.y > 0.03 ? BF.AIR : 0)
  );
}

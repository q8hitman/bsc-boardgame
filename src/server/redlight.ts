import { CLUB, isClubChar } from "../shared/football/club";
import type { FbInput } from "../shared/football/types";
import type { PoolShot } from "../shared/pool/types";
import {
  RING_R0, HALL_DISC, HALL_ROOM_R, HALL_ROOMS, HALL_WALL, HALL_X, hallRoom, MG_CALL, MG_LOCK, MG_ROUNDS, MG_SPIN, MG_TURN,
  RING_SECONDS, ringRadius, RL_FIELD, RL_GRACE_MS, RL_HALF_W, RL_LEN, RL_LIGHT_CODE, RL_MEMES, RL_MOVING, RL_POT_EACH,
  RL_SECONDS, RL_TURN_MS, SHOW_NAMES, type RlFrame, type RlLight, type RlRunner, type RlState, type ShowGame,
} from "../shared/redlight";
import { type Body, type BodyEvent, flagsOf, motionOf, newBody, NO_INPUT, type ShowInput, stepBodies } from "../shared/show/bodies";
import type { Anim } from "../shared/types";
import type { GameRunner, RunnerHost } from "./runner";

/** Test-only knob (tools/redlight-check.ts): how many times faster than real time the game runs. Not a mode. */
export const RL_TEST = { speed: 1 };

const TICK_MS = 1000 / 30;
const INTRO_MS = 5200;
const FINAL_MS = 5200;
/** the survivors' moment between two games of the show, and the intro of the later games */
const BETWEEN_MS = 7000;
const HALL_INTRO_MS = 4200;
/** a phone resends its controls every 200 ms while something is held: older than this = let go */
const STALE_INPUT_MS = 600;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const r2 = (v: number) => Math.round(v * 100) / 100;

/** the computer behind a duck: where it heads, how late it notices the doll turning, and whether it's a troll
 *  (pushes and grabs ducks near it just before the song ends) */
interface Brain {
  laneX: number;
  react: number;
  troll: boolean;
  restUntil: number;
  nextMove: number;
  stop: boolean;
  /** «الدوامة»: the room this duck is heading for (-1 none) */
  room: number;
  /** rolled once: how quickly this duck notices the doll (0 sharp, 1 average, 2 sloppy) */
  skill: number;
}

/** «ضوء أحمر، ضوء أخضر»: see src/shared/redlight.ts. Every duck moves freely (stick, push, grab, jump:
 *  src/shared/show/bodies.ts). Flow: intro -> play (green / turning / red, until everyone is out or across, or the
 *  clock runs out) -> final -> end. Moving while the doll watches puts you out, even if someone pushed or dragged you.
 *  GameState.sport.total = metres reached, survivors on top. */
export class RedlightGame implements GameRunner {
  private loop: ReturnType<typeof setInterval> | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private bodies: Body[] = [];
  private runners = new Map<string, RlRunner>();
  private brains = new Map<string, Brain>();
  private inputs = new Map<string, { inp: ShowInput; at: number }>();
  private events: BodyEvent[] = [];
  private over = true;
  private last = 0;
  private tickN = 0;

  constructor(private h: RunnerHost) {}

  private get s() {
    return this.h.state;
  }
  private get rl(): RlState {
    return this.s.redlight!;
  }
  private get speed() {
    return Math.max(1, RL_TEST.speed);
  }
  private now() {
    return Date.now();
  }
  private later(ms: number, fn: () => void) {
    this.timers.push(setTimeout(fn, ms / this.speed));
  }
  private emit(anim?: Anim) {
    this.h.emit(anim);
  }

  start() {
    this.stop();
    this.over = false;
    const s = this.s;
    const usedChars = new Set<string>();
    const usedNums = new Set<number>();
    const num = () => {
      for (;;) {
        const n = 1 + Math.floor(Math.random() * 456);
        if (!usedNums.has(n)) return usedNums.add(n), n;
      }
    };
    const charFor = (want?: string) => {
      if (want && isClubChar(want) && !usedChars.has(want)) return usedChars.add(want), want;
      const free = CLUB.filter((c) => !usedChars.has(c.id));
      const list = free.length ? free : CLUB;
      const c = list[Math.floor(Math.random() * list.length)].id;
      usedChars.add(c);
      return c;
    };
    const nameOf = (char: string) => CLUB.find((c) => c.id === char)?.name ?? "بطة";
    // people first (they keep their own duck), then numbered computer contestants up to RL_FIELD
    const runners: RlRunner[] = s.players.map((p) => {
      const char = charFor(p.char);
      // in game the duck goes by its character's name
      return { id: p.id, pid: p.id, name: nameOf(char), char, num: num(), x: 0, z: 0 };
    });
    while (runners.length < RL_FIELD) {
      const n = num();
      const char = charFor();
      runners.push({ id: `npc-${n}`, name: nameOf(char), char, num: n, x: 0, z: 0 });
    }
    // a loose crowd behind the start line, shuffled
    // three tight rows, so the crowd bumps and shoves from the first second
    const PER = 7;
    const spots = runners.map((_, i) => ({ x: -RL_HALF_W + 2 + ((i % PER) + (Math.floor(i / PER) % 2) * 0.5) * ((RL_HALF_W * 2 - 4) / PER), z: -1.2 - Math.floor(i / PER) * 1.5 }));
    for (let i = spots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [spots[i], spots[j]] = [spots[j], spots[i]];
    }
    runners.forEach((r, i) => {
      r.x = r2(spots[i].x + rand(-0.2, 0.2));
      r.z = r2(spots[i].z);
    });
    this.runners = new Map(runners.map((r) => [r.id, r]));
    this.bodies = runners.map((r) => newBody(r.id, r.x, r.z, 0));
    this.brains = new Map(
      runners.map((r): [string, Brain] => {
        const roll = Math.random();
        const skill = roll < 0.7 ? 0 : roll < 0.92 ? 1 : 2;
        return [r.id, { laneX: r.x, react: this.reaction(skill), troll: Math.random() < 0.18, restUntil: 0, nextMove: 0, stop: false, skill, room: -1 }];
      }),
    );
    this.inputs.clear();
    this.events = [];
    const now = this.now();
    s.redlight = {
      stage: "intro", light: "green", lightAt: now, lightUntil: now + INTRO_MS, startAt: now + INTRO_MS,
      endsAt: now + INTRO_MS + RL_SECONDS * 1000, runners, out: {}, done: {}, pot: 0, game: "redlight", step: 1,
    };
    s.sport = { id: "redlight", round: 0, rounds: 1, lanes: {}, cards: {}, total: {}, busyUntil: {}, open: [], better: "high" };
    s.winnerIds = undefined;
    s.table = undefined;
    s.football = undefined;
    this.updateTotals();
    this.h.setPhase("intro");
    this.emit({ kind: "banner", title: "ضوء أحمر، ضوء أخضر", text: "تحرّك وقت الضوء الأخضر. لما تلف الدمية: ضوء أحمر، واللي يتحرك ينطرد… حتى لو أحد دزّه" });
    // the loop runs through the intro too: people can walk about and shove each other behind the line
    this.last = now;
    this.loop = setInterval(() => this.tick(), TICK_MS);
    // testing in one-device play: ?show=mingle / ?show=ring skips straight to that game with everyone in
    const g = globalThis as { location?: { search: string } };
    const from = g.location ? new URLSearchParams(g.location.search).get("show") : null;
    if (from === "mingle" || from === "ring") {
      this.timers.forEach(clearTimeout);
      this.timers = [];
      for (const r of runners) s.redlight.done[r.id] = now;
      if (from === "ring") s.redlight.game = "mingle";
      this.later(600, () => this.between(from));
      return;
    }
    this.later(INTRO_MS, () => this.play());
  }

  /** how late a computer duck lets go after the song stops (ms): sharp ones always stop in time, average ones
   *  sometimes slip, sloppy ones usually do (about 7-9 of 20 out by the end) */
  private reaction(skill: number) {
    return skill === 0 ? rand(150, 420) : skill === 1 ? rand(450, 850) : rand(700, 1150);
  }

  stop() {
    this.over = true;
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  private play() {
    if (this.over) return;
    const rl = this.rl;
    const now = this.now();
    rl.stage = "play";
    rl.startAt = now;
    rl.endsAt = now + (RL_SECONDS * 1000) / this.speed;
    this.h.setPhase("sport", (RL_SECONDS * 1000) / this.speed);
    this.green();
  }

  /** the doll sings with its back turned, for a length nobody can count on (short, normal or long; no long ones
   *  near the end); now and then the song stops but the doll does not turn (a fake) */
  private green() {
    if (this.over || (this.rl.game && this.rl.game !== "redlight")) return;
    const leftMs = Math.max(0, this.rl.endsAt - this.now()) * this.speed;
    const roll = Math.random();
    let ms = roll < 0.25 ? rand(1600, 2400) : roll < 0.8 ? rand(2400, 4200) : rand(4200, 6500);
    if (leftMs < 15000) ms = Math.min(ms, 3200);
    this.setLight("green", ms);
    this.later(ms, () => (Math.random() < 0.08 ? this.fake() : this.turning()));
  }
  /** the song cuts off, everybody freezes... and the doll keeps its back turned: the song goes on */
  private fake() {
    if (this.over || (this.rl.game && this.rl.game !== "redlight")) return;
    const ms = rand(700, 1100);
    this.setLight("turning", ms, true);
    this.later(ms, () => this.green());
  }
  private turning() {
    if (this.over || (this.rl.game && this.rl.game !== "redlight")) return;
    this.setLight("turning", RL_TURN_MS);
    this.later(RL_TURN_MS, () => this.red());
  }
  private red() {
    if (this.over || (this.rl.game && this.rl.game !== "redlight")) return;
    // a quick look now and then (straight back to singing), otherwise a long stare
    const ms = Math.random() < 0.12 ? 800 : rand(1700, 3100);
    this.setLight("red", ms);
    this.later(ms, () => this.green());
  }
  private setLight(light: RlLight, ms: number, fake = false) {
    const rl = this.rl;
    const now = this.now();
    rl.light = light;
    rl.fake = fake || undefined;
    rl.lightAt = now;
    rl.lightUntil = now + ms / this.speed;
    // a new song: the computer ducks run again (they only stop once per turn of the head)
    if (light === "green") for (const b of this.brains.values()) b.stop = false;
    this.updateTotals();
    this.emit();
    this.sendFrame();
  }

  private tick() {
    if (this.over) return;
    const now = this.now();
    const dt = Math.min(0.1, ((now - this.last) / 1000) * this.speed);
    this.last = now;
    const rl = this.rl;
    const playing = rl.stage === "play";
    const sinceTurn = (now - rl.lightAt) * this.speed;
    // who the computer plays: the extras, lobby bots, and anyone whose phone dropped
    const cpu = (id: string) => {
      const r = this.runners.get(id);
      if (!r?.pid) return true;
      const p = this.s.players.find((x) => x.id === r.pid);
      return !p || p.isBot || !p.connected;
    };
    const input = (id: string): ShowInput => {
      if (rl.out[id]) return NO_INPUT;
      let inp: ShowInput;
      if (cpu(id)) inp = this.think(id, sinceTurn, now);
      else {
        const got = this.inputs.get(id);
        inp = !got || now - got.at > STALE_INPUT_MS ? NO_INPUT : got.inp;
      }
      // across the line: safe, and no more shoving the ducks still arriving
      if (rl.done[id]) inp = { ...inp, push: false, grab: false };
      lastIn.set(id, inp);
      return inp;
    };
    const lastIn = new Map<string, ShowInput>();
    const watching = playing && rl.light === "red" && sinceTurn > RL_GRACE_MS;
    const pushers: string[] = [];
    stepBodies(this.bodies, input, dt, (b) => this.boundsFor(b), (e) => {
      this.events.push(e);
      if (watching && rl.game !== "mingle" && rl.game !== "ring" && (e[0] === "push" || e[0] === "grab")) pushers.push(e[1]);
    });
    if (rl.game === "mingle" || rl.game === "ring") return this.hallTick(dt, now);
    let changed = false;
    // a shove while the doll watches is moving too: the one who shoved is out with the one who flew
    for (const id of pushers) {
      const b = this.bodies.find((o) => o.id === id);
      if (b && !b.frozen && !rl.out[id] && !rl.done[id]) {
        this.knockOut(b, "moved");
        changed = true;
      }
    }
    for (const b of this.bodies) {
      if (b.frozen) continue;
      const id = b.id;
      // across the line: safe (and can't wander back onto the field)
      if (playing && !rl.done[id] && b.z >= RL_LEN) {
        rl.done[id] = now;
        changed = true;
      }
      // moving = trying to move (stick or buttons held), or flying from a shove, or being dragged. A duck that
      // stands still and only gets bumped by someone running into it is not caught.
      const li = lastIn.get(id);
      const still = !!li && !li.x && !li.z && !li.push && !li.grab && !li.jump && b.stun <= 0 && !b.grabbedBy;
      if (watching && !rl.done[id] && !still && motionOf(b) > RL_MOVING) {
        this.knockOut(b, "moved");
        changed = true;
      }
    }
    if (++this.tickN % 2 === 0) this.sendFrame();
    if (changed) {
      this.updateTotals();
      this.emit();
    }
    if (!playing) return;
    const left = this.bodies.filter((b) => !rl.out[b.id] && !rl.done[b.id]);
    if (!left.length) return this.finish();
    if (now >= rl.endsAt) {
      for (const b of left) this.knockOut(b, "time");
      this.updateTotals();
      this.emit({ kind: "banner", title: "خلص الوقت!", text: "اللي ما وصل خط النهاية طلع" });
      this.finish();
    }
  }

  /** where a duck may be: behind the line during the intro, the field while playing, the safe zone once across */
  private boundsFor(b: Body) {
    const rl = this.rl;
    if (rl.game === "mingle" || rl.game === "ring") return { minX: HALL_X - HALL_WALL, maxX: HALL_X + HALL_WALL, minZ: -HALL_WALL, maxZ: HALL_WALL };
    if (rl.done[b.id]) return { minX: -RL_HALF_W, maxX: RL_HALF_W, minZ: RL_LEN, maxZ: RL_LEN + 7 };
    if (rl.stage === "intro") return { minX: -RL_HALF_W, maxX: RL_HALF_W, minZ: -6, maxZ: 0 };
    return { minX: -RL_HALF_W, maxX: RL_HALF_W, minZ: -6, maxZ: RL_LEN + 7 };
  }

  /** a computer duck: runs while the doll sings (with little pauses), lets go when it turns (a bit late sometimes);
   *  trolls shove or grab a duck near them just before the song ends */
  private think(id: string, sinceTurn: number, now: number): ShowInput {
    const rl = this.rl;
    const me = this.bodies.find((b) => b.id === id)!;
    const br = this.brains.get(id)!;
    if (rl.game === "mingle") return this.thinkMingle(me, br, now);
    if (rl.game === "ring") return this.thinkRing(me, br, now);
    if (rl.done[id]) {
      // across: wander a little out of the way
      return { x: 0, z: me.z < RL_LEN + 3 ? 0.6 : 0, push: false, grab: false, jump: false };
    }
    if (rl.stage !== "play") return NO_INPUT;
    // drift towards its own lane, straight on to the finish
    const dir = { x: Math.max(-0.4, Math.min(0.4, (br.laneX - me.x) * 0.15)), z: 1 };
    if (rl.light === "green") {
      if (now < br.restUntil) return NO_INPUT;
      if (Math.random() < 0.003 * this.speed) br.restUntil = now + rand(150, 450) / this.speed;
      let push = false;
      let grab = false;
      // a troll near the end of the song: shove whoever is right in front, or grab someone next to it
      const songLeft = (rl.lightUntil - now) * this.speed;
      if (br.troll && songLeft < 900) {
        const near = this.bodies.find((o) => o !== me && !o.frozen && !rl.done[o.id] && Math.hypot(o.x - me.x, o.z - me.z) < 1.6);
        if (near) {
          dir.x = (near.x - me.x) * 0.8;
          dir.z = Math.max(0.2, near.z - me.z);
          if (Math.random() < 0.5) push = true;
          else grab = true;
        }
      }
      return { x: dir.x, z: dir.z, push, grab, jump: false };
    }
    // the song stopped: keep going until this duck notices (counted from the start of the turn)
    const sinceStop = rl.light === "turning" ? sinceTurn : sinceTurn + RL_TURN_MS;
    if (!br.stop && sinceStop < br.react) return { x: dir.x, z: dir.z, push: false, grab: false, jump: false };
    if (!br.stop) {
      br.stop = true;
      br.react = this.reaction(br.skill);
    }
    // a troll standing still while the doll watches: shoves the duck right in front of it (that one moves = out)
    if (br.troll && rl.light === "red" && Math.random() < 0.01 * this.speed) {
      const fx = Math.sin(me.face);
      const fz = Math.cos(me.face);
      const victim = this.bodies.find((o) => {
        if (o === me || o.frozen || rl.done[o.id]) return false;
        const dx = o.x - me.x;
        const dz = o.z - me.z;
        const d = Math.hypot(dx, dz);
        return d < 1.6 && d > 0.01 && (dx * fx + dz * fz) / d > 0.6;
      });
      // (it is caught for it as well, so only the sloppy trolls do it)
      if (victim && br.skill === 2) return { x: 0, z: 0, push: true, grab: false, jump: false };
    }
    return NO_INPUT;
  }

  private knockOut(b: Body, why: "moved" | "time" | "room" | "ring") {
    const rl = this.rl;
    // in the later games: the later you went out, the higher you stand on the podium
    const step = rl.step ?? 1;
    const r0 = this.runners.get(b.id);
    if (step > 1 && r0?.pid && this.s.sport) this.s.sport.total[r0.pid] = RL_LEN + (step - 1) * 100 + this.alive().length;
    rl.out[b.id] = { at: this.now(), x: r2(b.x), meme: Math.floor(Math.random() * RL_MEMES.length), why };
    rl.pot += RL_POT_EACH;
    // whoever held it lets go; it leaves the field
    for (const o of this.bodies) {
      if (o.grabbing === b.id) o.grabbing = undefined;
      if (o.grabbedBy === b.id) o.grabbedBy = undefined;
    }
    b.grabbing = b.grabbedBy = undefined;
    b.frozen = true;
  }

  private sendFrame() {
    const rl = this.s.redlight;
    if (!rl) return;
    const r: RlFrame["r"] = {};
    for (const b of this.bodies) r[b.id] = [r2(b.x), r2(b.z), r2(b.y), r2(b.face), flagsOf(b)];
    const f: RlFrame = { sv: 1, t: this.now(), L: RL_LIGHT_CODE[rl.light], r };
    if (this.events.length) {
      f.e = this.events.slice(-30);
      this.events = [];
    }
    this.h.frame(f);
  }

  /** metres reached for each room player (the field is RL_LEN metres; the line counts as all of it) */
  private updateTotals() {
    const sp = this.s.sport;
    const rl = this.s.redlight;
    if (!sp || !rl) return;
    const step = rl.step ?? 1;
    for (const b of this.bodies) {
      const r = this.runners.get(b.id);
      if (!r?.pid) continue;
      // in the later games: everyone still in is ahead of everyone who went out earlier
      if (step > 1) {
        if (!rl.out[b.id]) sp.total[r.pid] = RL_LEN + step * 100 + 50;
        continue;
      }
      sp.total[r.pid] = Math.max(0, Math.round(rl.done[b.id] ? RL_LEN : Math.min(RL_LEN, b.z)));
    }
  }

  private finish() {
    if (this.over) return;
    const rl0 = this.rl;
    const alive = this.bodies.filter((b) => !rl0.out[b.id] && (rl0.game !== "redlight" && rl0.game !== undefined ? true : rl0.done[b.id]));
    const next: ShowGame | undefined = rl0.game === "mingle" ? "ring" : rl0.game === "ring" ? undefined : "mingle";
    if (next && alive.length >= 2) return this.between(next);
    this.over = true;
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
    this.timers.forEach(clearTimeout);
    this.timers = [];
    const s = this.s;
    const rl = this.rl;
    rl.stage = "over";
    rl.light = "red";
    this.sendFrame();
    this.updateTotals();
    s.winnerIds = s.players.filter((p) => !rl.out[p.id] && (rl.game === "redlight" || !rl.game ? rl.done[p.id] : true)).map((p) => p.id);
    this.h.setPhase("final");
    this.emit({ kind: "win", playerId: s.winnerIds[0] ?? "" });
    this.timers.push(
      setTimeout(() => {
        this.h.setPhase("end");
        this.emit({ kind: "none" });
      }, FINAL_MS / this.speed),
    );
  }

  // ---------------------------------------------------------------- between games, «الدوامة», «الحلبة»

  private alive() {
    const rl = this.rl;
    return this.bodies.filter((b) => !rl.out[b.id]);
  }

  /** the survivors' moment: who made it, the pot, what comes next (the loop keeps running, nobody moves) */
  private between(next: ShowGame) {
    // the red light's song / turn / stare chain (and any round timers) stop here
    this.timers.forEach(clearTimeout);
    this.timers = [];
    const rl = this.rl;
    const now = this.now();
    // whoever did not finish the game is out now (red light: the ones still on the field)
    if (rl.game === "redlight" || !rl.game) for (const b of this.bodies) if (!rl.out[b.id] && !rl.done[b.id]) this.knockOut(b, "time");
    rl.stage = "between";
    rl.between = { next, until: now + BETWEEN_MS / this.speed };
    this.h.setPhase("intro", BETWEEN_MS / this.speed);
    rl.mingle = undefined;
    rl.ring = undefined;
    this.updateTotals();
    const n = this.alive().length;
    this.emit({ kind: "banner", title: `نجوا ${n}`, text: `اللعبة الجاية: ${SHOW_NAMES[next]}` });
    this.later(BETWEEN_MS, () => (next === "mingle" ? this.startMingle() : this.startRing()));
  }

  /** the survivors walk into the hall: a ring of ducks on the spinning floor */
  private enterHall(game: ShowGame, radius: number) {
    const rl = this.rl;
    const now = this.now();
    const alive = this.alive();
    alive.forEach((b, i) => {
      const a = (i / alive.length) * Math.PI * 2;
      Object.assign(b, { x: HALL_X + Math.sin(a) * radius, z: Math.cos(a) * radius, y: 0, vx: 0, vz: 0, vy: 0, stun: 0, grabbing: undefined, grabbedBy: undefined, grabLeft: 0, pushCd: 0, pushT: 9, grabCd: 0, jumpHeld: false });
      b.face = a + Math.PI;
      b.frozen = false;
    });
    // the ones already out stay parked far away
    for (const b of this.bodies) if (rl.out[b.id]) Object.assign(b, { x: -500, z: -500, frozen: true });
    for (const br of this.brains.values()) br.room = -1;
    rl.game = game;
    rl.step = (rl.step ?? 1) + 1;
    rl.stage = "intro";
    rl.done = {};
    rl.between = undefined;
    rl.light = "green";
    rl.lightAt = now;
    rl.lightUntil = now + HALL_INTRO_MS / this.speed;
    this.updateTotals();
    this.h.setPhase("intro");
  }

  private startMingle() {
    if (this.over) return;
    this.enterHall("mingle", 5);
    this.emit({ kind: "banner", title: SHOW_NAMES.mingle, text: "الأرض تدور. لما يوقف الصوت ينقال رقم: ادخل غرفة فيها هالعدد بالضبط، والزايد دزّه برّا" });
    this.later(HALL_INTRO_MS, () => this.mingleSpin(1));
  }

  private mingleSpin(round: number) {
    if (this.over) return;
    const rl = this.rl;
    const ms = rand(MG_SPIN[0], MG_SPIN[1]) * 1000;
    const now = this.now();
    rl.stage = "play";
    rl.done = {};
    rl.mingle = { phase: "spin", round, call: 0, open: [], until: now + ms / this.speed };
    for (const br of this.brains.values()) {
      br.room = -1;
      br.react = rand(250, 1100) * (br.skill === 2 ? 1.6 : 1);
    }
    this.setLight("green", ms);
    this.h.setPhase("sport", ms / this.speed);
    this.later(ms, () => this.mingleCall());
  }

  /** the music stops: a number, and just enough open rooms that about a third will not fit */
  private mingleCall() {
    if (this.over) return;
    const rl = this.rl;
    const k = this.alive().length;
    const safe = Math.max(1, Math.min(k - 1, Math.round(k * 0.66)));
    // a number whose rooms come closest to the safe count (a little randomness between equally good ones)
    const opts = [2, 3, 4]
      .map((n) => ({ n, rooms: Math.max(1, Math.min(HALL_ROOMS, Math.round(safe / n))) }))
      .filter((o) => o.n * o.rooms < k)
      .map((o) => ({ ...o, miss: Math.abs(o.n * o.rooms - safe) + Math.random() * 0.9 }))
      .sort((a, b) => a.miss - b.miss);
    const call = opts[0]?.n ?? 1;
    const rooms = opts[0]?.rooms ?? Math.max(1, k - 1);
    const idx = [...Array(HALL_ROOMS).keys()].sort(() => Math.random() - 0.5).slice(0, rooms).sort((a, b) => a - b);
    const now = this.now();
    rl.mingle = { phase: "call", round: rl.mingle?.round ?? 1, call, open: idx, until: now + (MG_CALL * 1000) / this.speed };
    rl.lightAt = now;
    this.setLight("turning", MG_CALL * 1000);
    this.later(MG_CALL * 1000, () => this.mingleLock());
  }

  /** the doors shut: a room with exactly the number is safe; a crowded room keeps the ones nearest its middle */
  private mingleLock() {
    if (this.over) return;
    const rl = this.rl;
    const mg = rl.mingle!;
    const inRoom = new Map<number, Body[]>();
    for (const b of this.alive()) {
      const i = this.roomOf(b);
      if (i >= 0) inRoom.set(i, [...(inRoom.get(i) ?? []), b]);
    }
    const safe = new Set<string>();
    for (const [i, list] of inRoom) {
      if (list.length < mg.call) continue;
      const c = hallRoom(i);
      list.sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z));
      for (const b of list.slice(0, mg.call)) safe.add(b.id);
    }
    const now = this.now();
    for (const b of this.alive()) {
      if (safe.has(b.id)) rl.done[b.id] = now;
      else this.knockOut(b, "room");
    }
    mg.phase = "lock";
    mg.until = now + (MG_LOCK * 1000) / this.speed;
    this.setLight("red", MG_LOCK * 1000);
    this.updateTotals();
    const left = this.alive().length;
    if (mg.round >= MG_ROUNDS || left <= 4) this.later(MG_LOCK * 1000, () => this.finish());
    else this.later(MG_LOCK * 1000, () => this.mingleSpin(mg.round + 1));
  }

  /** which open room a duck stands in (-1 none) */
  private roomOf(b: { x: number; z: number }) {
    const mg = this.rl.mingle;
    if (!mg) return -1;
    for (const i of mg.open) {
      const c = hallRoom(i);
      if (Math.hypot(b.x - c.x, b.z - c.z) <= HALL_ROOM_R) return i;
    }
    return -1;
  }

  private startRing() {
    if (this.over) return;
    this.enterHall("ring", 5.5);
    this.emit({ kind: "banner", title: SHOW_NAMES.ring, text: "الحلبة تصغر. اللي يطيح برّاها ينطرد، وآخر واحد يبقى ياخذ الحصالة" });
    this.later(HALL_INTRO_MS, () => {
      if (this.over) return;
      const rl = this.rl;
      const now = this.now();
      rl.stage = "play";
      rl.ring = { from: now, to: now + (RING_SECONDS * 1000) / this.speed };
      rl.startAt = now;
      rl.endsAt = rl.ring.to;
      this.setLight("green", RING_SECONDS * 1000);
      this.h.setPhase("sport", (RING_SECONDS * 1000) / this.speed);
    });
  }

  /** after the bodies moved, in the hall: the floor carries everyone round, walls and doors hold them, the ring
   *  throws out whoever is off it */
  private hallTick(dt: number, now: number) {
    const rl = this.rl;
    const mg = rl.mingle;
    let changed = false;
    const falling: { b: Body; d: number }[] = [];
    for (const b of this.bodies) {
      if (b.frozen) continue;
      let dx = b.x - HALL_X;
      let dz = b.z;
      // the spinning floor: everybody on it goes round with it
      if (rl.game === "mingle" && mg?.phase === "spin" && Math.hypot(dx, dz) < HALL_DISC + 0.5) {
        const a = MG_TURN * dt;
        const c = Math.cos(a);
        const sn = Math.sin(a);
        [dx, dz] = [dx * c + dz * sn, -dx * sn + dz * c];
        b.face -= a;
      }
      let d = Math.hypot(dx, dz);
      // while the doors are shut nobody leaves the floor (a gentle walk back after a round)
      const lim = rl.game === "ring" ? (rl.ring ? HALL_WALL - 0.4 : RING_R0 - 0.5) : rl.game === "mingle" && mg?.phase !== "call" && !rl.done[b.id] ? HALL_DISC : HALL_WALL - 0.4;
      if (d > lim) {
        const back = Math.min(d - lim, rl.game === "mingle" && mg?.phase === "spin" ? 7 * dt : d);
        const k = (d - back) / d;
        dx *= k;
        dz *= k;
        d -= back;
      }
      b.x = HALL_X + dx;
      b.z = dz;
      // off the ring (and not in the air) = out (decided below, all together)
      if (rl.game === "ring" && rl.stage === "play" && rl.ring && b.y < 0.05 && d > ringRadius(rl.ring, now) + 0.25) falling.push({ b, d });
    }
    if (falling.length) {
      if (falling.length >= this.alive().length) falling.sort((p, q) => p.d - q.d).shift();
      for (const f of falling) this.knockOut(f.b, "ring");
      changed = true;
    }
    if (++this.tickN % 2 === 0) this.sendFrame();
    if (changed) {
      this.updateTotals();
      this.emit();
    }
    if (rl.game === "ring" && rl.stage === "play") {
      const left = this.alive();
      if (left.length <= 1 || now >= rl.endsAt) this.finish();
    }
  }

  /** a computer duck in «الدوامة»: drifts about while the music plays; on the call, a short think, then the nearest
   *  open room with space (the dim ones ignore space); in a crowded room a troll shoves the nearest stranger out */
  private thinkMingle(me: Body, br: Brain, now: number): ShowInput {
    const rl = this.rl;
    const mg = rl.mingle;
    if (rl.stage !== "play" || !mg) return NO_INPUT;
    if (mg.phase === "spin") {
      if (Math.random() < 0.02) br.laneX = rand(0, Math.PI * 2);
      const tx = HALL_X + Math.sin(br.laneX) * 4 - me.x;
      const tz = Math.cos(br.laneX) * 4 - me.z;
      const d = Math.hypot(tx, tz);
      return d > 1 ? { x: (tx / d) * 0.45, z: (tz / d) * 0.45, push: false, grab: false, jump: false } : NO_INPUT;
    }
    if (mg.phase !== "call") return NO_INPUT;
    if ((now - rl.lightAt) * this.speed < br.react) return NO_INPUT;
    // how many are in (or heading for) each open room
    const count = new Map<number, number>();
    const person = (id: string) => this.runners.get(id)?.pid !== undefined;
    for (const [id, o] of this.brains) if (o.room >= 0 && !rl.out[id] && id !== me.id && !person(id)) count.set(o.room, (count.get(o.room) ?? 0) + 1);
    for (const o of this.alive()) {
      if (!person(o.id) && this.brains.get(o.id)?.room !== -1) continue;
      const i = this.roomOf(o);
      if (i >= 0 && o !== me) count.set(i, (count.get(i) ?? 0) + 1);
    }
    const dim = br.skill === 2;
    if (br.room < 0 || (!dim && (count.get(br.room) ?? 0) >= mg.call && this.roomOf(me) !== br.room)) {
      const byDist = [...mg.open].sort((a, b) => {
        const ca = hallRoom(a);
        const cb = hallRoom(b);
        return Math.hypot(ca.x - me.x, ca.z - me.z) - Math.hypot(cb.x - me.x, cb.z - me.z);
      });
      br.room = byDist.find((i) => dim || (count.get(i) ?? 0) < mg.call) ?? byDist[0] ?? -1;
    }
    if (br.room < 0) return NO_INPUT;
    const c = hallRoom(br.room);
    const tx = c.x - me.x;
    const tz = c.z - me.z;
    const d = Math.hypot(tx, tz);
    // inside and crowded: a troll shoves the nearest one in the room
    if (d < HALL_ROOM_R && br.troll && (count.get(br.room) ?? 0) >= mg.call) {
      const v = this.alive().find((o) => o !== me && this.roomOf(o) === br.room && Math.hypot(o.x - me.x, o.z - me.z) < 1.6);
      if (v && Math.random() < 0.08 * this.speed) return { x: (v.x - me.x) * 0.3, z: (v.z - me.z) * 0.3, push: true, grab: false, jump: false };
    }
    if (d < 0.7) return NO_INPUT;
    return { x: tx / d, z: tz / d, push: false, grab: false, jump: false };
  }

  /** a computer duck on «الحلبة»: keeps near the middle, goes for the nearest duck and shoves it outwards */
  private thinkRing(me: Body, br: Brain, now: number): ShowInput {
    const rl = this.rl;
    if (rl.stage !== "play" || !rl.ring) return NO_INPUT;
    const R = ringRadius(rl.ring, now);
    const dx = me.x - HALL_X;
    const dz = me.z;
    const d = Math.hypot(dx, dz);
    // near the edge: back to the middle first
    if (d > R - 1.2) return { x: -dx / d, z: -dz / d, push: false, grab: false, jump: false };
    let best: Body | undefined;
    let bd = 99;
    for (const o of this.alive()) {
      if (o === me) continue;
      const od = Math.hypot(o.x - me.x, o.z - me.z);
      if (od < bd) [best, bd] = [o, od];
    }
    if (!best) return NO_INPUT;
    const tx = best.x - me.x;
    const tz = best.z - me.z;
    const n = Math.max(0.01, Math.hypot(tx, tz));
    // lazy ducks wait a bit between attacks
    if (now < br.restUntil) return { x: (-dx / Math.max(1, d)) * 0.3, z: (-dz / Math.max(1, d)) * 0.3, push: false, grab: false, jump: false };
    if (bd < 1.5) {
      br.restUntil = now + rand(300, 1400) * (br.skill === 2 ? 2 : 1) / this.speed;
      return { x: tx / n, z: tz / n, push: true, grab: false, jump: false };
    }
    return { x: (tx / n) * 0.8, z: (tz / n) * 0.8, push: false, grab: false, jump: false };
  }

  /** host skip: during the intro the game starts now; while playing the clock runs out now */
  timeUp() {
    if (this.over || !this.s.redlight) return;
    // the later games of the show run on their own clocks (skipping would break the rounds)
    if (this.rl.game === "mingle" || this.rl.game === "ring" || this.rl.stage === "between") return;
    if (this.rl.stage === "intro") {
      this.timers.forEach(clearTimeout);
      this.timers = [];
      return this.play();
    }
    this.rl.endsAt = this.now();
  }

  /** a phone dropped: the computer plays its duck until it comes back (checked every tick) */
  playFor(_pid: string) {}
  shoot(_pid: string, _shot: PoolShot) {}
  /** the phone's stick (world direction x, z in fb x / y) and buttons: a = push, b = grab, k = jump */
  input(pid: string, input: FbInput) {
    if (this.over || !this.s.redlight) return;
    if (!this.runners.get(pid)) return;
    this.inputs.set(pid, { inp: { x: input.x, z: input.y, push: !!input.a, grab: !!input.b, jump: !!input.k }, at: this.now() });
  }
}

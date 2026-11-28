import { CLUB, isClubChar } from "../shared/football/club";
import type { FbInput } from "../shared/football/types";
import type { PoolShot } from "../shared/pool/types";
import {
  RL_FIELD, RL_GRACE_MS, RL_HALF_W, RL_LEN, RL_LIGHT_CODE, RL_MEMES, RL_MOVING, RL_POT_EACH, RL_SECONDS, RL_TURN_MS,
  type RlFrame, type RlLight, type RlRunner, type RlState,
} from "../shared/redlight";
import { type Body, type BodyEvent, flagsOf, motionOf, newBody, NO_INPUT, type ShowInput, stepBodies } from "../shared/show/bodies";
import type { Anim } from "../shared/types";
import type { GameRunner, RunnerHost } from "./runner";

/** Test-only knob (tools/redlight-check.ts): how many times faster than real time the game runs. Not a mode. */
export const RL_TEST = { speed: 1 };

const TICK_MS = 1000 / 30;
const INTRO_MS = 5200;
const FINAL_MS = 5200;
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
    const spots = runners.map((_, i) => ({ x: -RL_HALF_W + 2 + ((i % 10) + (Math.floor(i / 10) % 2) * 0.5) * ((RL_HALF_W * 2 - 4) / 10), z: -1.2 - Math.floor(i / 10) * 1.6 }));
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
      runners.map((r) => [r.id, { laneX: r.x, react: this.reaction(), troll: Math.random() < 0.3, restUntil: 0, nextMove: 0, stop: false }]),
    );
    this.inputs.clear();
    this.events = [];
    const now = this.now();
    s.redlight = {
      stage: "intro", light: "green", lightAt: now, lightUntil: now + INTRO_MS, startAt: now + INTRO_MS,
      endsAt: now + INTRO_MS + RL_SECONDS * 1000, runners, out: {}, done: {}, pot: 0,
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
    this.later(INTRO_MS, () => this.play());
  }

  /** most computer ducks stop in time; a few are slow (they get caught now and then) */
  private reaction() {
    return Math.random() < 0.28 ? rand(750, 1300) : rand(150, 520);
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

  /** the doll sings with its back turned; the song gets shorter as the clock runs down */
  private green() {
    if (this.over) return;
    const left = Math.max(0, this.rl.endsAt - this.now()) / ((RL_SECONDS * 1000) / this.speed);
    const ms = rand(1800, 2600) + left * rand(700, 2600);
    this.setLight("green", ms);
    this.later(ms, () => this.turning());
  }
  private turning() {
    if (this.over) return;
    this.setLight("turning", RL_TURN_MS);
    this.later(RL_TURN_MS, () => this.red());
  }
  private red() {
    if (this.over) return;
    const ms = rand(1700, 3100);
    this.setLight("red", ms);
    this.later(ms, () => this.green());
  }
  private setLight(light: RlLight, ms: number) {
    const rl = this.rl;
    const now = this.now();
    rl.light = light;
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
      if (cpu(id)) return this.think(id, sinceTurn, now);
      const got = this.inputs.get(id);
      if (!got || now - got.at > STALE_INPUT_MS) return NO_INPUT;
      return got.inp;
    };
    stepBodies(this.bodies, input, dt, (b) => this.boundsFor(b), (e) => this.events.push(e));
    let changed = false;
    const watching = playing && rl.light === "red" && sinceTurn > RL_GRACE_MS;
    for (const b of this.bodies) {
      if (b.frozen) continue;
      const id = b.id;
      // across the line: safe (and can't wander back onto the field)
      if (playing && !rl.done[id] && b.z >= RL_LEN) {
        rl.done[id] = now;
        changed = true;
      }
      if (watching && !rl.done[id] && motionOf(b) > RL_MOVING) {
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
      br.react = this.reaction();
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
      if (victim) return { x: 0, z: 0, push: true, grab: false, jump: false };
    }
    return NO_INPUT;
  }

  private knockOut(b: Body, why: "moved" | "time") {
    const rl = this.rl;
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
    for (const b of this.bodies) {
      const r = this.runners.get(b.id);
      if (r?.pid) sp.total[r.pid] = Math.max(0, Math.round(rl.done[b.id] ? RL_LEN : Math.min(RL_LEN, b.z)));
    }
  }

  private finish() {
    if (this.over) return;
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
    s.winnerIds = s.players.filter((p) => rl.done[p.id]).map((p) => p.id);
    this.h.setPhase("final");
    this.emit({ kind: "win", playerId: s.winnerIds[0] ?? "" });
    this.timers.push(
      setTimeout(() => {
        this.h.setPhase("end");
        this.emit({ kind: "none" });
      }, FINAL_MS / this.speed),
    );
  }

  /** host skip: during the intro the game starts now; while playing the clock runs out now */
  timeUp() {
    if (this.over || !this.s.redlight) return;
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

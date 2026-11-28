import { CLUB, isClubChar } from "../shared/football/club";
import type { FbInput } from "../shared/football/types";
import type { PoolShot } from "../shared/pool/types";
import {
  RL_ACCEL, RL_FIELD, RL_GRACE_MS, RL_HALF_W, RL_LEN, RL_LIGHT_CODE, RL_MEMES, RL_MOVING, RL_POT_EACH, RL_SECONDS, RL_SPEED,
  RL_TURN_MS, type RlFrame, type RlLight, type RlRunner, type RlState,
} from "../shared/redlight";
import type { Anim } from "../shared/types";
import type { GameRunner, RunnerHost } from "./runner";

/** Test-only knob (tools/redlight-check.ts): how many times faster than real time the game runs. Not a mode. */
export const RL_TEST = { speed: 1 };

const TICK_MS = 1000 / 30;
const INTRO_MS = 5200;
const FINAL_MS = 5200;
/** a phone resends "holding" every 200 ms: older than this = let go */
const STALE_INPUT_MS = 600;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const round2 = (v: number) => Math.round(v * 100) / 100;

/** the moving part of a contestant (only on the server; the views get frames) */
interface Body {
  r: RlRunner;
  x: number;
  y: number;
  v: number;
  held: boolean;
  /** the computer plays this one: room bots, the extra contestants, and a person whose phone dropped */
  cpu: boolean;
  /** computer: how late it lets go when the doll turns (ms after the song ends), and its own little rhythm */
  react: number;
  restUntil: number;
}

/** «وقف يا بط!»: see src/shared/redlight.ts. Flow: intro (the rules banner) -> play (green / turning / red until
 *  everyone is out or across, or the clock runs out) -> final (who survived) -> end. GameState.sport is filled too
 *  (total = metres reached, survivors on top) for the pad, the end screen and the win record. */
export class RedlightGame implements GameRunner {
  private loop: ReturnType<typeof setInterval> | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private bodies: Body[] = [];
  private lastInput = new Map<string, number>();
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
  /** game time: server ms, sped up in tests */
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
    // the field: everybody in the room, then numbered computer contestants up to RL_FIELD
    const usedChars = new Set<string>();
    const usedNums = new Set<number>();
    const num = () => {
      for (;;) {
        const n = 1 + Math.floor(Math.random() * 456);
        if (!usedNums.has(n)) {
          usedNums.add(n);
          return n;
        }
      }
    };
    const charFor = (want?: string) => {
      if (want && isClubChar(want) && !usedChars.has(want)) {
        usedChars.add(want);
        return want;
      }
      const free = CLUB.filter((c) => !usedChars.has(c.id));
      const c = (free.length ? free : CLUB)[Math.floor(Math.random() * (free.length || CLUB.length))].id;
      usedChars.add(c);
      return c;
    };
    const runners: RlRunner[] = s.players.map((p) => ({ id: p.id, pid: p.id, name: p.name, char: charFor(p.char), num: num(), y: 0 }));
    // people first so they keep their own duck; then the extras
    while (runners.length < RL_FIELD) {
      const n = num();
      runners.push({ id: `npc-${n}`, name: `متسابق ${String(n).padStart(3, "0").replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[+d])}`, char: charFor(), num: n, y: 0 });
    }
    // lanes: spread evenly across the field, shuffled
    const lanes = runners.map((_, i) => -RL_HALF_W + 1.4 + (i * (RL_HALF_W * 2 - 2.8)) / Math.max(1, runners.length - 1));
    for (let i = lanes.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [lanes[i], lanes[j]] = [lanes[j], lanes[i]];
    }
    runners.forEach((r, i) => (r.y = round2(lanes[i])));
    this.bodies = runners.map((r) => {
      const p = r.pid ? s.players.find((x) => x.id === r.pid) : undefined;
      return {
        r, x: 0, y: r.y, v: 0, held: false, cpu: !p || p.isBot || !p.connected,
        // most computer ducks stop in time; a few are slow (they get caught now and then)
        react: Math.random() < 0.22 ? rand(650, 1150) : rand(180, 560),
        restUntil: 0,
      };
    });
    this.lastInput.clear();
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
    this.emit({ kind: "banner", title: "وقف يا بط!", text: "اركض لما البطة الكبيرة تغني. لما تلف وتطالعكم وقّف! اللي يتحرك يطلع" });
    this.later(INTRO_MS, () => this.play());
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
    this.last = now;
    this.loop = setInterval(() => this.tick(), TICK_MS);
  }

  /** the doll sings with its back turned; the song gets shorter as the clock runs down */
  private green() {
    if (this.over) return;
    const rl = this.rl;
    const left = Math.max(0, rl.endsAt - this.now()) / (RL_SECONDS * 1000 / this.speed);
    const ms = rand(1700, 2600) + left * rand(800, 2600);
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
    const ms = rand(1700, 3200);
    this.setLight("red", ms);
    this.later(ms, () => this.green());
  }
  private setLight(light: RlLight, ms: number) {
    const rl = this.rl;
    const now = this.now();
    rl.light = light;
    rl.lightAt = now;
    rl.lightUntil = now + ms / this.speed;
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
    // people whose phone dropped are played by the computer (and get their duck back when they return)
    for (const b of this.bodies) {
      if (!b.r.pid) continue;
      const p = this.s.players.find((x) => x.id === b.r.pid);
      b.cpu = !p || p.isBot || !p.connected;
      if (!b.cpu && b.held && now - (this.lastInput.get(b.r.pid) ?? 0) > STALE_INPUT_MS) b.held = false;
    }
    const sinceTurn = ((now - rl.lightAt) * this.speed);
    const watching = rl.light === "red" && sinceTurn > RL_GRACE_MS;
    let changed = false;
    for (const b of this.bodies) {
      const id = b.r.id;
      if (rl.out[id] || rl.done[id]) continue;
      if (b.cpu) this.think(b, sinceTurn);
      const want = b.held ? RL_SPEED : 0;
      b.v += (want - b.v) * Math.min(1, dt * RL_ACCEL);
      if (b.v < 0.02) b.v = 0;
      b.x += b.v * dt;
      if (b.x >= RL_LEN) {
        b.x = RL_LEN;
        rl.done[id] = now;
        b.held = false;
        changed = true;
        continue;
      }
      if (watching && b.v > RL_MOVING) {
        this.knockOut(b, "moved");
        changed = true;
      }
    }
    if (++this.tickN % 2 === 0) this.sendFrame();
    if (changed) {
      this.updateTotals();
      this.emit();
    }
    const left = this.bodies.filter((b) => !rl.out[b.r.id] && !rl.done[b.r.id]);
    if (!left.length) return this.finish();
    if (now >= rl.endsAt) {
      // the clock ran out: everybody still on the field is out
      for (const b of left) this.knockOut(b, "time");
      this.updateTotals();
      this.emit({ kind: "banner", title: "خلص الوقت!", text: "اللي ما وصل خط النهاية طلع" });
      this.finish();
    }
  }

  /** a computer duck: runs while the doll sings (with little pauses), lets go when it turns, a bit late sometimes */
  private think(b: Body, sinceTurn: number) {
    const rl = this.rl;
    const now = this.now();
    if (rl.light === "green") {
      if (now < b.restUntil) return void (b.held = false);
      b.held = true;
      // now and then a short hesitation
      if (Math.random() < 0.004 * this.speed) b.restUntil = now + rand(150, 500) / this.speed;
      return;
    }
    // the song stopped: keep running until this duck notices
    if (b.held && sinceTurn > b.react) {
      b.held = false;
      // next time a different reaction (some ducks never learn)
      b.react = Math.random() < 0.14 ? rand(700, 1200) : rand(160, 560);
    }
  }

  private knockOut(b: Body, why: "moved" | "time") {
    const rl = this.rl;
    rl.out[b.r.id] = { at: this.now(), x: round2(b.x), meme: Math.floor(Math.random() * RL_MEMES.length), why };
    rl.pot += RL_POT_EACH;
    b.held = false;
    b.v = 0;
  }

  private sendFrame() {
    const rl = this.s.redlight;
    if (!rl) return;
    const r: RlFrame["r"] = {};
    for (const b of this.bodies) r[b.r.id] = [round2(b.x), round2(b.y), b.v > 0.3 ? 1 : 0];
    this.h.frame({ sv: 1, t: this.now(), L: RL_LIGHT_CODE[rl.light], r });
  }

  /** metres reached for each room player (the field is RL_LEN metres; the line counts as all of it) */
  private updateTotals() {
    const sp = this.s.sport;
    const rl = this.s.redlight;
    if (!sp || !rl) return;
    for (const b of this.bodies) if (b.r.pid) sp.total[b.r.pid] = Math.round(rl.done[b.r.id] ? RL_LEN : b.x);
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
  input(pid: string, input: FbInput) {
    if (this.over || !this.s.redlight) return;
    const b = this.bodies.find((x) => x.r.pid === pid);
    if (!b) return;
    this.lastInput.set(pid, this.now());
    // running only counts once the game is on (holding through the intro does nothing)
    b.held = !!input.a && this.rl.stage === "play";
  }
}

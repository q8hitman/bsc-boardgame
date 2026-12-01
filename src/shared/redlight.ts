/** «ضوء أحمر، ضوء أخضر» — the first game of the duck survival show (our own take on red light / green light).
 *  Everybody runs to the finish line while the giant duck doll sings with its back turned. When the song stops it
 *  turns round and watches: anyone still moving is out. Whoever crosses the line before the clock runs out survives.
 *
 *  The server (src/server/redlight.ts) runs it at 30 Hz and sends positions ~15 times a second as frames on the
 *  football frame channel ("fb:frame", tagged `sv: 1`); the slower facts (the light, who is out, who made it) are in
 *  GameState.redlight. Input is the football input: `a` = holding the run button. */

export const RL_ID = "redlight";
/** contestants on the field: people + lobby bots, topped up with numbered computer contestants */
export const RL_FIELD = 20;
/** the field (metres): ducks start behind z = 0 and run to the finish line at z = RL_LEN; across x in
 *  [-RL_HALF_W, RL_HALF_W]. Movement itself is src/shared/show/bodies.ts */
export const RL_LEN = 76;
export const RL_HALF_W = 12;
/** faster than this (m/s, a push or a grab counts) while the doll watches = caught */
export const RL_MOVING = 0.55;
/** the whole game's clock (s) */
export const RL_SECONDS = 44;
/** the doll's head turn (ms) and the time after it before anyone is caught (reaction + network, ms) */
export const RL_TURN_MS = 430;
export const RL_GRACE_MS = 300;
/** what goes into the piggy bank for each duck that is out */
export const RL_POT_EACH = 100;

export type RlLight = "green" | "turning" | "red";
export const RL_LIGHT_CODE: Record<RlLight, number> = { green: 0, turning: 1, red: 2 };

/** one contestant on the field (a room player, or a numbered computer contestant with no `pid`) */
export interface RlRunner {
  id: string;
  /** the room player behind this duck (missing for the extra computer contestants) */
  pid?: string;
  name: string;
  /** club character (sprite strip /assets/football/<char>-blue.png) */
  char: string;
  /** the contestant number on the shirt, 1..456 */
  num: number;
  /** starting spot across the field (x) and how far behind the line (z) */
  x: number;
  z: number;
}

/** the games of one show, in order: red light, then «الدوامة» (get into a room with exactly the number called),
 *  then the final «الحلبة» (stay on a shrinking ring, shove the others off). Whoever is out stays out. */
export type ShowGame = "redlight" | "mingle" | "ring";
export const SHOW_ORDER: ShowGame[] = ["redlight", "mingle", "ring"];
export const SHOW_NAMES: Record<ShowGame, string> = { redlight: "ضوء أحمر، ضوء أخضر", mingle: "الدوامة", ring: "الحلبة" };

/** the hall of the later games, far from the red light field (out of sight in the fog): its centre (x, 0) */
export const HALL_X = 300;
/** the spinning floor (radius, m) where everyone waits while the music plays */
export const HALL_DISC = 9;
/** the rooms round the hall: how many, how far their pads are from the centre, the pad radius */
export const HALL_ROOMS = 8;
export const HALL_ROOM_AT = 13.5;
export const HALL_ROOM_R = 2.3;
/** the hall's outer wall (ducks stay inside this radius) */
export const HALL_WALL = 16.2;
/** «الدوامة»: rounds, the music (s), the time to get into a room (s), the pause after the doors close (s) */
export const MG_ROUNDS = 3;
export const MG_SPIN: [number, number] = [5, 7.5];
export const MG_CALL = 9;
export const MG_LOCK = 3;
/** the floor turns this fast while the music plays (rad/s): it carries everyone round */
export const MG_TURN = 0.32;
/** «الحلبة»: the ring shrinks from R0 to R1 metres over RING_SECONDS; off the ring = out */
export const RING_R0 = 9;
export const RING_R1 = 2.4;
export const RING_SECONDS = 40;
export const hallRoom = (i: number) => {
  const a = (i / HALL_ROOMS) * Math.PI * 2;
  return { x: HALL_X + Math.sin(a) * HALL_ROOM_AT, z: Math.cos(a) * HALL_ROOM_AT, a };
};
/** the ring's radius at server time t */
export const ringRadius = (rg: { from: number; to: number }, t: number) => {
  const k = Math.max(0, Math.min(1, (t - rg.from) / Math.max(1, rg.to - rg.from)));
  return RING_R0 + (RING_R1 - RING_R0) * k;
};

export interface RlState {
  /** which game of the show this is (missing = red light), and its place in the show (1-based) */
  game?: ShowGame;
  step?: number;
  /** between two games: the survivors' moment (until server time `until`), then `next` starts */
  between?: { next: ShowGame; until: number };
  /** «الدوامة»: the music plays (spin), a number is called and some rooms open (call), the doors shut (lock) */
  mingle?: { phase: "spin" | "call" | "lock"; round: number; call: number; open: number[]; until: number };
  /** «الحلبة»: the shrinking ring (server times) */
  ring?: { from: number; to: number };
  stage: "intro" | "play" | "between" | "over";
  light: RlLight;
  /** the song stopped but the doll will not turn (a fake-out; shown like any stop) */
  fake?: boolean;
  /** server time the current light started, and when it will change (green: when the song ends) */
  lightAt: number;
  lightUntil: number;
  /** server time the clock started and runs out */
  startAt: number;
  endsAt: number;
  runners: RlRunner[];
  /** runner id -> how they went out: server time, x where they stopped, meme index (into RL_MEMES), why */
  out: Record<string, { at: number; x: number; meme: number; why: "moved" | "time" | "room" | "ring" }>;
  /** runner id -> server time they crossed the line */
  done: Record<string, number>;
  /** the piggy bank: RL_POT_EACH for every duck that is out */
  pot: number;
}

/** a position snapshot: per duck [x, z, y, facing, flags (BF in show/bodies.ts)] (2 decimals), the light code,
 *  server time, and what happened since the last frame (pushes, grabs, jumps) for sounds and effects */
export interface RlFrame {
  sv: 1;
  t: number;
  L: number;
  r: Record<string, [number, number, number, number, number]>;
  e?: (string | number)[][];
}

/** what the feed says when a duck is out (one plain word, like the show's announcer) */
export const RL_MEMES = ["انطرد"];

/** «وقف يا بط!» — the first game of the duck survival show (our own take on red light / green light).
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
export const RL_HALF_W = 17;
/** faster than this (m/s, a push or a grab counts) while the doll watches = caught */
export const RL_MOVING = 0.55;
/** the whole game's clock (s) */
export const RL_SECONDS = 60;
/** the doll's head turn (ms) and the time after it before anyone is caught (reaction + network, ms) */
export const RL_TURN_MS = 550;
export const RL_GRACE_MS = 380;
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

export interface RlState {
  stage: "intro" | "play" | "over";
  light: RlLight;
  /** server time the current light started, and when it will change (green: when the song ends) */
  lightAt: number;
  lightUntil: number;
  /** server time the clock started and runs out */
  startAt: number;
  endsAt: number;
  runners: RlRunner[];
  /** runner id -> how they went out: server time, x where they stopped, meme index (into RL_MEMES), why */
  out: Record<string, { at: number; x: number; meme: number; why: "moved" | "time" }>;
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

/** light-hearted lines when a duck is caught (made up, nobody mocked) */
export const RL_MEMES = [
  "شفتك!",
  "وين رايح يا حلو؟",
  "حتى الرمشة محسوبة",
  "تحرّكت؟ 🤨",
  "طارت الريشة",
  "كان قريب… بس لا",
  "ما تقدر تخدعني",
  "اوووه لا",
  "روح البيت مع السلامة",
  "رجليك سبقوا مخك",
  "البطة ما تنام",
  "خلاص، فرّخت",
];
/** what the doll sings while its back is turned (our own chant) */
export const RL_SONG = "يا بطّة يا بطّة… لا تتحرّكين!";

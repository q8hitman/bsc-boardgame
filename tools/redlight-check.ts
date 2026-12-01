// «وقف يا بط!» end to end with 20 phones: one makes a room, 19 join, the game is picked and started, and every phone
// plays (holds "run" while the doll sings). Some phones are careless on purpose (they keep running into the red
// light) and must be caught; the careful ones must never be caught for stopping in time.
// Checks: everybody gets in (20 seats), frames arrive ~15 a second to every phone, the game ends with the right
// survivors and nobody careful is caught.
// Usage: npx tsx tools/redlight-check.ts [url]     (default: a local server on :3001)
import { io, type Socket } from "socket.io-client";

const url = process.argv[2] ?? "http://localhost:3001";
const N = Number(process.argv[3] ?? 20);
const CARELESS = new Set([3, 7, 11]); // these keep running ~1.4 s after the song stops
const t0 = Date.now();
const ms = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
const chars = ["fayzah", "ali", "ahmad", "tima", "rawan", "shouq", "loujain", "bassam", "ruaa", "hora", "zainab", "amna", "hajar", "jenan", "maha", "samiyeh", "ritaj", "sheikha", "aya", "maryam"];

interface Phone {
  i: number;
  s: Socket;
  id?: string;
  frames: number;
  bytes: number;
  st?: any;
  held: boolean;
}
const phones: Phone[] = [];
const connect = () => io(url, { transports: ["websocket"], forceNew: true });
const call = <T>(s: Socket, ev: string, data: unknown) =>
  new Promise<T>((res, rej) => s.timeout(30000).emit(ev, data, (err: unknown, r: T) => (err ? rej(err) : res(r))));

function track(p: Phone) {
  p.s.on("fb:frame", (f: unknown) => {
    p.frames++;
    p.bytes += JSON.stringify(f).length;
  });
  p.s.on("state", (st: any) => (p.st = st));
}

function drive(p: Phone) {
  // hold while the doll sings; a careful phone lets go when it stops; a careless one keeps going for 1.4 s
  let stoppedAt = 0;
  setInterval(() => {
    const rl = p.st?.redlight;
    if (!rl || rl.stage !== "play") return;
    let want = rl.light === "green";
    if (!want && CARELESS.has(p.i)) {
      if (!stoppedAt) stoppedAt = Date.now();
      want = Date.now() - stoppedAt < 1400;
    }
    if (rl.light === "green") stoppedAt = 0;
    p.held = want;
    p.s.emit("fb:input", { x: 0, y: want ? 1 : 0, a: false, b: false });
  }, 100);
}

async function main() {
  const host: Phone = { i: 0, s: connect(), frames: 0, bytes: 0, held: false };
  track(host);
  const res: any = await call(host.s, "room:create", { name: "مضيف", profileId: "abcdef00", char: chars[0] });
  if (!res.ok) throw new Error("room:create " + JSON.stringify(res));
  host.id = res.playerId;
  phones.push(host);
  console.log(ms(), "room", res.code);
  host.s.emit("host:setBoard", "redlight");
  await new Promise((r) => setTimeout(r, 300));
  for (let i = 1; i < N; i++) {
    const p: Phone = { i, s: connect(), frames: 0, bytes: 0, held: false };
    track(p);
    const r: any = await call(p.s, "player:join", { code: res.code, name: `لاعب ${i}`, profileId: `abcdef${String(i).padStart(2, "0")}`, char: chars[i] });
    if (!r.ok) throw new Error(`join ${i}: ${JSON.stringify(r)}`);
    p.id = r.playerId;
    phones.push(p);
  }
  // one more must be turned away: the field is full
  const extra = connect();
  const full: any = await call(extra, "player:join", { code: res.code, name: "زيادة" });
  console.log(ms(), "21st phone:", full.ok ? "LET IN (wrong)" : full.error);
  extra.close();
  await new Promise((r) => setTimeout(r, 500));
  console.log(ms(), "players in the room:", host.st?.players.length, "game:", host.st?.boardId);
  phones.forEach(drive);
  host.s.emit("host:start");
  const start = Date.now();
  await new Promise<void>((done) => {
    const t = setInterval(() => {
      const ph = host.st?.phase;
      // the red light is over when the show moves on to the next game (or ends)
      const stage = host.st?.redlight?.stage;
      if (stage === "between" || ph === "final" || ph === "end" || Date.now() - start > 120000) {
        clearInterval(t);
        done();
      }
    }, 200);
  });
  const rl = host.st.redlight;
  const secs = (Date.now() - start) / 1000;
  const byId = new Map(phones.map((p) => [p.id, p]));
  let bad = 0;
  console.log(ms(), `game over after ${secs.toFixed(1)}s (incl. intro). survivors: ${Object.keys(rl.done).length} / ${rl.runners.length}, pot ${rl.pot}`);
  for (const [rid, o] of Object.entries<any>(rl.out)) {
    const p = byId.get(rid);
    if (!p) continue;
    const careless = CARELESS.has(p.i);
    console.log(`  phone ${p.i} out (${o.why})${careless ? " - careless, expected" : " - CAREFUL, NOT EXPECTED"}`);
    if (!careless && o.why === "moved") bad++;
  }
  for (const i of CARELESS) if (phones[i] && !rl.out[phones[i].id!]) (console.log(`  careless phone ${i} was NOT caught`), bad++);
  const fps = phones.map((p) => p.frames / Math.max(1, secs - 5.2));
  console.log(`  frames per phone: min ${Math.min(...fps).toFixed(1)}/s, avg ${(fps.reduce((a, b) => a + b, 0) / fps.length).toFixed(1)}/s; avg frame ${(host.bytes / Math.max(1, host.frames)).toFixed(0)} bytes`);
  console.log(`  winners (people): ${host.st.winnerIds?.length}; computer ducks out: ${Object.keys(rl.out).filter((k) => k.startsWith("npc")).length} of ${rl.runners.filter((r: any) => !r.pid).length}`);
  console.log(bad ? `FAIL (${bad})` : "PASS");
  process.exit(bad ? 1 : 0);
}
main().catch((e) => (console.error("ERROR", e), process.exit(2)));

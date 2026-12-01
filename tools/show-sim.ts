// The whole survival show with computer ducks only, run fast (RL_TEST.speed): red light -> «الدوامة» -> «الحلبة».
// Prints how many are left after each game and round, so the balance can be judged without playing.
// Usage: npx tsx tools/show-sim.ts [shows=5] [speed=8]
import { RedlightGame, RL_TEST } from "../src/server/redlight";
import type { GameState } from "../src/shared/types";

const SHOWS = Number(process.argv[2] ?? 5);
RL_TEST.speed = Number(process.argv[3] ?? 8);

function once(n: number) {
  return new Promise<void>((done) => {
    const state = { players: [], phase: "lobby" } as unknown as GameState;
    const log: string[] = [];
    let lastKey = "";
    const host = {
      state,
      emit() {
        const rl = state.redlight;
        if (!rl) return;
        const left = rl.runners.length - Object.keys(rl.out).length;
        const key = `${rl.game}:${rl.stage}:${rl.mingle?.round ?? ""}:${rl.mingle?.phase ?? ""}`;
        if (key !== lastKey && (rl.stage === "between" || rl.mingle?.phase === "lock" || rl.stage === "over")) {
          log.push(`${rl.game}${rl.mingle ? ` r${rl.mingle.round} (call ${rl.mingle.call}, ${rl.mingle.open.length} rooms)` : ""} -> ${left} left`);
        }
        lastKey = key;
      },
      setPhase(p: string) {
        (state as { phase: string }).phase = p;
        if (p === "end") {
          const rl = state.redlight!;
          const why: Record<string, number> = {};
          for (const o of Object.values(rl.out)) why[o.why] = (why[o.why] ?? 0) + 1;
          console.log(`show ${n}: ${log.join(" | ")} | end: ${rl.runners.length - Object.keys(rl.out).length} winner(s), pot ${rl.pot}, out by ${JSON.stringify(why)}`);
          g.stop();
          done();
        }
      },
      frame() {},
    };
    const g = new RedlightGame(host as never);
    g.start();
  });
}

for (let i = 1; i <= SHOWS; i++) await once(i);
process.exit(0);

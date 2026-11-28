// Fill an existing room (made by a big screen, ?screen) with N phones that play «وقف يا بط!», to look at the big
// screen with a full field. The first phone is the host: it picks the game and starts it.
// Usage: npx tsx tools/redlight-drive.ts CODE [N=12] [url=http://localhost:3001]
import { io, type Socket } from "socket.io-client";

const code = (process.argv[2] ?? "").toUpperCase();
const N = Number(process.argv[3] ?? 12);
const url = process.argv[4] ?? "http://localhost:3001";
const chars = ["fayzah", "ali", "ahmad", "tima", "rawan", "shouq", "loujain", "bassam", "ruaa", "hora", "zainab", "amna", "hajar", "jenan", "maha", "samiyeh", "ritaj", "sheikha", "aya", "maryam"];
const names = ["عبدالله", "فايزة", "علي", "أحمد", "تيما", "روان", "شوق", "لجين", "بسام", "رؤى", "حوراء", "زينب", "آمنة", "هاجر", "جنان", "مها", "سامية", "رتاج", "شيخة", "آية"];

async function main() {
  const phones: { s: Socket; st?: any; careless: boolean }[] = [];
  for (let i = 0; i < N; i++) {
    const s = io(url, { transports: ["websocket"], forceNew: true });
    const p = { s, st: undefined as any, careless: i % 4 === 2 };
    s.on("state", (st: any) => (p.st = st));
    const r: any = await new Promise((res) => s.emit("player:join", { code, name: names[i % names.length], profileId: `abcdef${String(i).padStart(2, "0")}`, char: chars[i % chars.length] }, res));
    if (!r?.ok) throw new Error(JSON.stringify(r));
    phones.push(p);
    // the host picks the game first (a new big-screen room starts on a 4-seat board)
    if (i === 0) {
      s.emit("host:setBoard", "redlight");
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  await new Promise((r) => setTimeout(r, 800));
  phones[0].s.emit("host:start");
  console.log("started", code, N);
  for (const p of phones) {
    let stoppedAt = 0;
    setInterval(() => {
      const rl = p.st?.redlight;
      if (!rl || rl.stage !== "play") return;
      let want = rl.light === "green";
      if (!want && p.careless) {
        if (!stoppedAt) stoppedAt = Date.now();
        want = Date.now() - stoppedAt < 1200;
      }
      if (rl.light === "green") stoppedAt = 0;
      p.s.emit("fb:input", { x: 0, y: want ? 1 : 0, a: false, b: false });
    }, 100);
  }
  setTimeout(() => process.exit(0), 90000);
}
main().catch((e) => (console.error(e), process.exit(1)));

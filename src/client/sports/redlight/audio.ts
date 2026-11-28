/** «ضوء أحمر، ضوء أخضر» sounds, all synthesized (WebAudio, no files): the doll's little song while its back is turned (our
 *  own tune, squeezed into however long it sings), a whoosh and a tick when it turns, a boing and a crowd "ooh" when
 *  a duck is caught, a chime for every duck that makes it, and a short fanfare (or a sad slide) at the end. */
export class RedlightAudio {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private song: OscillatorNode[] = [];

  constructor(private on: boolean) {}

  unlock() {
    if (!this.on) return;
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    try {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.out = ctx.createGain();
      this.out.gain.value = 0.55;
      this.out.connect(ctx.destination);
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch {
      this.ctx = null;
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, at = 0, slideTo?: number) {
    const ctx = this.ctx;
    if (!ctx || !this.out) return null;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }

  private burst(dur: number, freq: number, vol: number, q = 1, sweepTo?: number) {
    const ctx = this.ctx;
    if (!ctx || !this.out || !this.noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.out);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  /** the doll's song, fitted into `ms` (8 notes; quicker when the song is short) */
  sing(ms: number) {
    this.hush();
    if (!this.ctx) return;
    // C major, a sing-song nursery rhythm of our own: sol mi la sol · mi re mi sol
    const notes = [392, 330, 440, 392, 330, 294, 330, 392];
    const step = Math.max(0.09, ms / 1000 / notes.length);
    notes.forEach((f, i) => {
      const o = this.tone(f, step * 0.85, "triangle", 0.22, i * step);
      if (o) this.song.push(o);
      const b = this.tone(f / 2, step * 0.6, "sine", 0.1, i * step);
      if (b) this.song.push(b);
    });
  }
  /** stop the song now (the doll turned, the game paused) */
  hush() {
    for (const o of this.song) {
      try {
        o.stop();
      } catch {
        /* already done */
      }
    }
    this.song = [];
  }
  /** a key press counts as the first touch (desktop) */
  unlockKey = () => this.unlock();
  push(loud: boolean) {
    this.burst(0.18, 300, loud ? 0.4 : 0.15, 1.2, 120);
    this.tone(150, 0.14, "sine", loud ? 0.35 : 0.12, 0, 80);
  }
  whiff() {
    this.burst(0.15, 1600, 0.12, 1, 600);
  }
  grab() {
    this.tone(330, 0.12, "triangle", 0.2, 0, 440);
    this.tone(440, 0.1, "triangle", 0.16, 0.08);
  }
  jump() {
    this.tone(420, 0.16, "triangle", 0.18, 0, 820);
  }
  bump() {
    this.tone(200, 0.08, "sine", 0.15, 0, 140);
  }
  turn() {
    this.hush();
    this.burst(0.45, 500, 0.3, 0.8, 2400);
    this.tone(880, 0.12, "square", 0.12, 0.42);
    this.tone(880, 0.12, "square", 0.12, 0.56);
  }
  caught(time: boolean) {
    this.tone(time ? 220 : 520, 0.35, "square", 0.16, 0, 110);
    this.tone(160, 0.25, "sine", 0.3, 0.05, 70);
    this.burst(0.7, 700, 0.18, 0.6);
  }
  safe(mine: boolean) {
    this.tone(mine ? 1047 : 784, 0.18, "triangle", mine ? 0.25 : 0.1);
    if (mine) this.tone(1319, 0.3, "triangle", 0.25, 0.12);
  }
  end(anyone: boolean) {
    this.hush();
    if (anyone) [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.28, "square", 0.18, i * 0.15));
    else this.tone(392, 0.9, "triangle", 0.2, 0, 150);
  }
  destroy() {
    this.hush();
    void this.ctx?.close();
    this.ctx = null;
  }
}

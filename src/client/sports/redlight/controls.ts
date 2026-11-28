/** The survival show's controls: a stick (left thumb, anywhere on the left half), three buttons on the right
 *  (دز push, مسكة grab — hold it, نط jump), and keys on a computer (WASD / arrows, J push, K grab, Space jump).
 *  Reports (stick x right / y forward, push, grab, jump) whenever it changes and every 120 ms while anything is
 *  held, so a lost message can't leave a duck running. */
export interface ShowPad {
  x: number;
  y: number;
  push: boolean;
  grab: boolean;
  jump: boolean;
}

export class ShowControls {
  readonly el: HTMLDivElement;
  private cb: ((p: ShowPad) => void) | null = null;
  private stick = { x: 0, y: 0 };
  private keys = new Set<string>();
  private btn = { push: false, grab: false, jump: false };
  private timer = 0;
  private touchId: number | null = null;
  private origin = { x: 0, y: 0 };
  private base: HTMLDivElement;
  private knob: HTMLDivElement;
  private last = "";

  constructor(root: HTMLElement, big: boolean) {
    this.el = document.createElement("div");
    this.el.className = `sc-pad${big ? " big" : ""} hidden`;
    this.el.innerHTML = `
      <div class="sc-zone"><div class="sc-base"><div class="sc-knob"></div></div><span class="sc-hint">حرّك</span></div>
      <div class="sc-btns">
        <button type="button" class="sc-b jump" data-b="jump">نط</button>
        <button type="button" class="sc-b grab" data-b="grab">مسكة</button>
        <button type="button" class="sc-b push" data-b="push">دز!</button>
      </div>
      <div class="sc-keys">حركة: WASD · دز: J · مسكة: K · نط: مسافة</div>`;
    root.appendChild(this.el);
    this.base = this.el.querySelector(".sc-base")!;
    this.knob = this.el.querySelector(".sc-knob")!;
    const zone = this.el.querySelector<HTMLDivElement>(".sc-zone")!;
    zone.addEventListener("pointerdown", (e) => {
      if (this.touchId !== null) return;
      e.preventDefault();
      this.touchId = e.pointerId;
      zone.setPointerCapture?.(e.pointerId);
      const r = zone.getBoundingClientRect();
      this.origin = { x: e.clientX, y: e.clientY };
      this.base.style.left = `${e.clientX - r.left}px`;
      this.base.style.top = `${e.clientY - r.top}px`;
      this.base.classList.add("on");
      this.move(e.clientX, e.clientY);
    });
    zone.addEventListener("pointermove", (e) => e.pointerId === this.touchId && this.move(e.clientX, e.clientY));
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.touchId) return;
      this.touchId = null;
      this.stick = { x: 0, y: 0 };
      this.knob.style.transform = "";
      this.base.classList.remove("on");
      this.base.style.left = this.base.style.top = "";
      this.send();
    };
    zone.addEventListener("pointerup", end);
    zone.addEventListener("pointercancel", end);
    this.el.querySelectorAll<HTMLButtonElement>(".sc-b").forEach((b) => {
      const k = b.dataset.b as "push" | "grab" | "jump";
      const down = (e: PointerEvent) => {
        e.preventDefault();
        b.setPointerCapture?.(e.pointerId);
        this.btn[k] = true;
        b.classList.add("held");
        navigator.vibrate?.(k === "push" ? 25 : 12);
        this.send();
      };
      const up = () => {
        this.btn[k] = false;
        b.classList.remove("held");
        this.send();
      };
      b.addEventListener("pointerdown", down);
      b.addEventListener("pointerup", up);
      b.addEventListener("pointercancel", up);
      b.addEventListener("lostpointercapture", up);
      b.addEventListener("contextmenu", (e) => e.preventDefault());
    });
    addEventListener("keydown", this.kd);
    addEventListener("keyup", this.ku);
    addEventListener("blur", this.blur);
  }

  private kd = (e: KeyboardEvent) => {
    if (!this.cb || e.target instanceof HTMLInputElement) return;
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "j", "k", " "].includes(k)) e.preventDefault();
    if (this.keys.has(k)) return;
    this.keys.add(k);
    this.send();
  };
  private ku = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
    this.send();
  };
  private blur = () => {
    this.keys.clear();
    this.send();
  };

  private move(x: number, y: number) {
    const R = 56;
    let dx = x - this.origin.x;
    let dy = y - this.origin.y;
    const d = Math.hypot(dx, dy);
    if (d > R) {
      dx = (dx / d) * R;
      dy = (dy / d) * R;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    // a small dead zone, then full speed quickly
    const m = Math.min(1, Math.max(0, (Math.hypot(dx, dy) - 8) / (R - 20)));
    const a = Math.atan2(dy, dx);
    this.stick = d > 8 ? { x: Math.cos(a) * m, y: -Math.sin(a) * m } : { x: 0, y: 0 };
    this.send();
  }

  /** what the player is doing right now */
  state(): ShowPad {
    const k = this.keys;
    let x = this.stick.x + (k.has("d") || k.has("arrowright") ? 1 : 0) - (k.has("a") || k.has("arrowleft") ? 1 : 0);
    let y = this.stick.y + (k.has("w") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0);
    const m = Math.hypot(x, y);
    if (m > 1) (x /= m), (y /= m);
    return { x, y, push: this.btn.push || k.has("j"), grab: this.btn.grab || k.has("k"), jump: this.btn.jump || k.has(" ") };
  }

  private send() {
    if (!this.cb) return;
    const s = this.state();
    const key = `${s.x.toFixed(2)},${s.y.toFixed(2)},${+s.push}${+s.grab}${+s.jump}`;
    const active = s.x !== 0 || s.y !== 0 || s.push || s.grab || s.jump;
    if (key !== this.last) {
      this.last = key;
      this.cb(s);
    }
    clearInterval(this.timer);
    if (active) this.timer = window.setInterval(() => this.cb?.(this.state()), 120);
  }

  /** send the current state again (something outside the pad changed what it means, e.g. the camera turned) */
  resend() {
    const s = this.state();
    if (this.cb && (s.x !== 0 || s.y !== 0)) this.cb(s);
  }

  set(cb: ((p: ShowPad) => void) | null) {
    this.cb = cb;
    this.el.classList.toggle("hidden", !cb);
    if (!cb) {
      clearInterval(this.timer);
      this.keys.clear();
      this.stick = { x: 0, y: 0 };
      this.btn = { push: false, grab: false, jump: false };
    }
  }
  /** out of the game (caught / safe): the buttons go grey */
  setEnabled(on: boolean) {
    this.el.classList.toggle("off", !on);
  }

  destroy() {
    clearInterval(this.timer);
    removeEventListener("keydown", this.kd);
    removeEventListener("keyup", this.ku);
    removeEventListener("blur", this.blur);
    this.el.remove();
  }
}

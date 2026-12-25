/* 날씨 검색창 엔진 — 물
 *
 * 고인 물(Pool)은 얕은 물의 흐름을 칸마다 계산합니다.
 *   손이 닿은 자리는 닦입니다. 닦인 물은 대부분 튀거나 묻어 나가고, 조금만 옆으로 밀립니다.
 *   잠시 뒤 둘레에 물이 넉넉하면 다시 흘러들어 메웁니다. 얇으면 마른 채로 남습니다.
 *   검색창 끝에서 넘친 물은 둥근 모서리를 타고 내려가 아래에 맺혔다가 떨어집니다.
 * 우산 아래에는 비가 들지 않고, 고여 있던 물도 바깥으로 물러납니다.
 */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N || N.Water) return;
  const { TAU, clamp, lerp, rand, ease, noise, resample, sprite } = N.u;

  const DX = 3; // 한 칸의 너비
  const GR = 1000; // 중력
  const TENSION = 120; // 표면장력: 잔물결을 고르게 편다
  const DRY = 0.22; // 이보다 얇으면 마른 것으로 본다
  const FALL = 1250;

  /** 물방울 한 알. 밝은 쪽 테두리와 반짝임만으로 투명하게 보이게 한다 */
  N.dropSprite = (dark) =>
    sprite(dark ? 'drop-d' : 'drop-l', 16, 16, (c) => {
      const g = c.createRadialGradient(6.4, 5.6, 0.5, 8, 8, 7);
      if (dark) {
        g.addColorStop(0, 'rgba(236,244,252,.55)');
        g.addColorStop(0.6, 'rgba(170,198,224,.42)');
        g.addColorStop(1, 'rgba(206,226,244,.78)');
      } else {
        g.addColorStop(0, 'rgba(232,242,250,.85)');
        g.addColorStop(0.55, 'rgba(168,196,220,.62)');
        g.addColorStop(1, 'rgba(92,130,166,.82)');
      }
      c.fillStyle = g;
      c.beginPath();
      c.arc(8, 8, 7, 0, TAU);
      c.fill();
      c.fillStyle = 'rgba(255,255,255,.95)';
      c.beginPath();
      c.ellipse(5.9, 5.2, 1.9, 1.3, -0.6, 0, TAU);
      c.fill();
    }, 4);

  /* ── 한 면에 고인 물 ─────────────────────────── */
  class Pool {
    constructor(st, g) {
      this.st = st;
      this.g = g;
      this.floor = g === st.floor;
      this.seed = rand(99);
      this.spill = [0, 0];
      this.next = [rand(12, 26), rand(12, 26)];
      this.layout();
    }
    layout() {
      const { g, st } = this;
      // 둥근 모서리가 가팔라지기 전까지만 물이 고인다
      this.x0 = g.x0 + g.a * 0.42;
      this.x1 = g.x1 - g.b * 0.42;
      const n = Math.max(8, Math.round((this.x1 - this.x0) / DX) + 1);
      this.cap = this.floor ? (st.busy ? (!st.still ? 8 : 6) : g.ice ? 7 : 15) : !st.still ? 5.4 : 4;
      this.pin = this.floor ? 2 : 2.4; // 이보다 두꺼워야 마른 자리로 번진다
      if (n !== this.n) {
        this.n = n;
        this.h = resample(this.h, n);
        this.dry = resample(this.dry, n);
        this.wiped = resample(this.wiped, n); // 방금 닦여 물이 들지 않는 자리
        for (const k of ['u', 'w', 'bed', 'eta', 'lap', 'flux', 'want']) this[k] = new Float32Array(n);
      }
      this.rebed();
    }
    /** 얼음이 자라거나 바닥이 옮겨 가면 물이 딛는 땅도 바뀐다 */
    rebed() {
      const { g } = this;
      for (let i = 0; i < this.n; i++) {
        const x = this.x0 + i * DX;
        const sx = x - g.x0;
        this.bed[i] = (this.floor ? (noise(sx * 0.011 + this.seed) - 0.5) * 4.4 + (noise(sx * 0.05 + this.seed) - 0.5) * 0.8 : g.y - g.raw(x)) + g.raw(x) - g.base(x); // 바닥은 조금 울퉁불퉁해서 낮은 곳부터 웅덩이가 생긴다
      }
    }
    idx(x) {
      return Math.round((x - this.x0) / DX);
    }
    at(x) {
      const p = (x - this.x0) / DX;
      if (p < 0 || p > this.n - 1) return 0;
      const i = Math.min(this.n - 2, p | 0);
      return lerp(this.h[i], this.h[i + 1], p - i);
    }
    /** 처음 모습: 낮은 곳부터 depth만큼 차 있게 */
    fill(depth) {
      for (let i = 0; i < this.n; i++) {
        const x = this.x0 + i * DX;
        if (this.st.shaded(x, this.g.y - 2)) continue;
        this.h[i] = Math.max(0, depth - this.bed[i] - (this.floor ? 0 : noise(x * 0.02 + this.seed) * depth * 0.9));
      }
    }
    add(x, vol, kick = 0) {
      const i = clamp(this.idx(x), 1, this.n - 2);
      const v = (vol / DX) * (1 - this.wiped[i]);
      this.h[i] += v * 0.5;
      this.h[i - 1] += v * 0.25;
      this.h[i + 1] += v * 0.25;
      this.u[i - 1] -= kick;
      this.u[i] += kick;
    }
    get wet() {
      let s = 0;
      for (let i = 0; i < this.n; i += 2) s += this.h[i];
      return s * DX * 2;
    }

    step(dt) {
      const { n, h, u, w, bed, dry, wiped, eta, lap, flux, want, cap, pin } = this;
      const k = dt / DX;
      // 우산 아래는 높은 땅이 된 것처럼 물이 물러난다
      const turn = (this.turn = ((this.turn || 0) + 1) % 4);
      if (!turn) {
        const any = this.st.umb?.open > 0.5;
        const { slant = 0 } = this.st;
        const ty = this.g.y - 3;
        for (let i = 0; i < n; i++) {
          if (!any && !dry[i]) continue;
          want[i] = any && this.st.shaded(this.x0 + i * DX, ty, slant) ? 1 : 0;
          dry[i] += (want[i] - dry[i]) * Math.min(1, dt * 4 * 2.6);
          if (dry[i] < 0.004) dry[i] = 0;
        }
      }
      const raise = cap + 4;
      const heal = dt / 1.6;
      for (let i = 0; i < n; i++) if (wiped[i]) wiped[i] = Math.max(0, wiped[i] - heal);
      for (let i = 0; i < n; i++) eta[i] = bed[i] + dry[i] * raise + h[i];
      for (let i = 0; i < n; i++) {
        const e = eta[i];
        const l = i > 0 && h[i - 1] > DRY ? eta[i - 1] : e;
        const r = i < n - 1 && h[i + 1] > DRY ? eta[i + 1] : e;
        lap[i] = h[i] > DRY ? (l + r - 2 * e) / (DX * DX) : 0;
      }
      for (let i = 0; i < n - 1; i++) {
        const a = h[i];
        const b = h[i + 1];
        const ba = eta[i] - a;
        const bb = eta[i + 1] - b;
        const deep = Math.max(eta[i], eta[i + 1]) - Math.max(ba, bb);
        if (deep <= 0.03) {
          w[i] = 0;
          continue;
        }
        let v = u[i] + (dt * (GR * (eta[i] - eta[i + 1]) - TENSION * (lap[i] - lap[i + 1]))) / DX;
        v /= 1 + dt * (0.45 + 24 / (deep * deep + 0.25)); // 얇을수록 끈끈하다
        // 마른 쪽으로는 표면장력을 이길 만큼 두꺼워야 번진다
        if (v > 0 && b < DRY && a + (ba - bb) * 1.5 < pin) v = 0;
        else if (v < 0 && a < DRY && b + (bb - ba) * 1.5 < pin) v = 0;
        if ((v > 0 && wiped[i + 1] > 0.1) || (v < 0 && wiped[i] > 0.1)) v = 0; // 닦인 자리로는 잠시 흘러들지 않는다
        w[i] = v > 340 ? 340 : v < -340 ? -340 : v;
      }
      w[n - 1] = 0;
      const vis = Math.min(0.2, (150 * dt) / (DX * DX));
      for (let i = 0; i < n - 1; i++) u[i] = w[i] + vis * ((i ? w[i - 1] : 0) - 2 * w[i] + w[i + 1]);
      for (let i = 0; i < n - 1; i++) flux[i] = u[i] > 0 ? u[i] * h[i] : u[i] * h[i + 1];
      for (let i = 0; i < n; i++) {
        const right = i < n - 1 && flux[i] > 0 ? flux[i] : 0;
        const left = i > 0 && flux[i - 1] < 0 ? -flux[i - 1] : 0;
        const out = (right + left) * k;
        if (out > h[i] && out > 0) {
          const s = h[i] / out;
          if (right) flux[i] *= s;
          if (left) flux[i - 1] *= s;
        }
      }
      const gone = this.st.raining ? 0 : dt * (this.st.snow ? 0.6 : 0.2); // 비가 그치면 서서히 빠진다
      for (let i = 0; i < n; i++) {
        let v = h[i] + ((i ? flux[i - 1] : 0) - (i < n - 1 ? flux[i] : 0)) * k;
        if (v > cap) v -= (v - cap) * Math.min(1, dt * (this.floor ? 1.4 : 0.8)); // 넘치는 만큼 스며든다
        v -= dt * (v < 0.8 ? 0.1 : 0.012) + dry[i] * dt * 0.9 + gone; // 마른다
        h[i] = v > 0 ? v : 0;
      }
      if (!this.floor) this.overflow(dt);
    }
    /** 검색창 끝에서 넘친 물 */
    overflow(dt) {
      const { n, h, spill, next } = this;
      for (const side of [0, 1]) {
        const i = side ? n - 1 : 0;
        const v = h[i];
        if (v > 0.7) {
          const q = Math.min(v - 0.4, (v * Math.sqrt(GR * v) * dt * 0.55) / DX);
          h[i] -= q;
          spill[side] += q * DX;
        }
        if (spill[side] > next[side]) {
          this.st.water.run(side, spill[side]);
          spill[side] = 0;
          next[side] = rand(12, 28);
        }
      }
    }

    /** 손이 물에 닿았는지 */
    near(x, y) {
      const { g } = this;
      if (x < this.x0 - 12 || x > this.x1 + 12) return false;
      const base = g.base(clamp(x, g.x0, g.x1));
      return y > base - this.at(clamp(x, this.x0, this.x1)) - 14 && y < base + (this.floor ? (this.st.lift ? 20 : 60) : 14);
    }
    /** 손 아래의 물을 닦는다. 닦아 낸 양을 돌려준다 */
    wipe(x, k = 1) {
      const { n, h, u, wiped } = this;
      const c = this.idx(x);
      let sum = 0;
      for (let j = -4; j <= 4; j++) {
        const q = c + j;
        if (q < 0 || q >= n) continue;
        const f = Math.abs(j) < 3 ? 1 : 0.55;
        const take = h[q] * Math.min(1, 0.92 * f * k);
        h[q] -= take;
        sum += take;
        u[q] *= 0.2;
        wiped[q] = Math.max(wiped[q], f);
      }
      return sum * DX;
    }
    /** 마우스로 닦기. 지나간 자리는 마르고, 물은 어디에서도 원래보다 높아지지 않는다 */
    sweep(s) {
      const { g, n, h, u, cap } = this;
      const dx = s.x1 - s.x0;
      const dir = Math.abs(dx) > 0.4 ? Math.sign(dx) : 0;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, s.y1 - s.y0) / DX));
      const vx = clamp(s.vx, -2600, 2600);
      let gone = 0;
      let at = 0;
      for (let k = 1; k <= steps; k++) {
        const x = lerp(s.x0, s.x1, k / steps);
        if (!this.near(x, lerp(s.y0, s.y1, k / steps))) continue;
        const got = this.wipe(x);
        if (got < 0.05) continue;
        at = x;
        let push = dir ? got * 0.16 : 0;
        gone += got - push;
        for (let m = 5; m < 19 && push > 0; m++) {
          const q = this.idx(x) + m * dir;
          if (q < 0 || q >= n) break;
          const part = Math.min(push, got * 0.03, Math.max(0, cap * 0.8 - h[q]) * DX);
          h[q] += part / DX;
          push -= part;
          const f = dir > 0 ? q : q - 1;
          if (f >= 0 && f < n - 1) u[f] += (clamp(vx * 0.2, -70, 70) - u[f]) * 0.12;
        }
        gone += push;
      }
      if (gone > 1) this.st.water.fling(at + dir * 10, g.base(clamp(at + dir * 10, g.x0, g.x1)) - 4, gone * 0.3, vx, 0.8);
      return gone > 0;
    }

    /** 물결 모양을 이어 그린다. top이면 윗선만 */
    trace(c, top) {
      const { n, h, g, x0, st } = this;
      let i = 0;
      while (i < n) {
        while (i < n && h[i] < DRY + 0.1) i++;
        if (i >= n) break;
        let j = i;
        while (j + 1 < n && h[j + 1] >= DRY + 0.1) j++;
        const xa = x0 + i * DX - 2.2;
        const xb = x0 + j * DX + 2.2;
        // 끝은 표면장력으로 둥글게 말린다
        const ra = i === 0 && this.floor ? 0.01 : clamp(h[Math.min(j, i + 2)] * 1.5 + 2.6, 3, 10);
        const rb = j === n - 1 && this.floor ? 0.01 : clamp(h[Math.max(i, j - 2)] * 1.5 + 2.6, 3, 10);
        const Y = (x, v) => {
          const ea = clamp((x - xa) / ra, 0, 1);
          const eb = clamp((xb - x) / rb, 0, 1);
          const e = Math.sqrt((1 - (1 - ea) ** 2) * (1 - (1 - eb) ** 2));
          return g.base(clamp(x, g.x0, g.x1)) - v * e;
        };
        const lo = this.floor && !g.ice && !g.silt ? g.y + (st.lift ? 0 : 2) : null;
        c.moveTo(xa, lo ?? g.base(clamp(xa, g.x0, g.x1)));
        if (ra < 0.1) c.lineTo(xa, Y(xa + 0.02, h[i]));
        if (ra > 0.1) c.lineTo(xa + ra * 0.08, Y(xa + ra * 0.08, h[i]));
        if (ra > 0.1) c.lineTo(xa + ra * 0.3, Y(xa + ra * 0.3, h[i]));
        let px = x0 + i * DX;
        let py = Y(px, h[i]);
        for (let k = i + 1; k <= j; k++) {
          const x = x0 + k * DX;
          const y = Y(x, h[k]);
          c.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
          px = x;
          py = y;
        }
        c.lineTo(px, py);
        if (rb > 0.1) c.lineTo(xb - rb * 0.3, Y(xb - rb * 0.3, h[j]));
        if (rb > 0.1) c.lineTo(xb - rb * 0.08, Y(xb - rb * 0.08, h[j]));
        if (rb < 0.1) c.lineTo(xb, Y(xb - 0.02, h[j]));
        c.lineTo(xb, lo ?? g.base(clamp(xb, g.x0, g.x1)));
        if (!top && lo === null) for (let k = j; k >= i; k -= 2) c.lineTo(x0 + k * DX, g.base(x0 + k * DX) + 0.4);
        if (!top) c.closePath();
        i = j + 1;
      }
    }
    draw(c) {
      const { g, st } = this;
      const dark = st.outDark;
      const y1 = g.y + (this.floor ? 0 : 3);
      const y0 = g.y - this.cap - 5;
      const f = c.createLinearGradient(0, y0, 0, y1);
      if (dark) {
        f.addColorStop(0, 'rgba(178,208,234,.34)');
        f.addColorStop(1, 'rgba(120,158,194,.40)');
      } else {
        f.addColorStop(0, 'rgba(176,205,228,.52)');
        f.addColorStop(1, this.floor ? 'rgba(120,160,194,.60)' : 'rgba(126,166,200,.62)');
      }
      c.beginPath();
      this.trace(c);
      c.fillStyle = f;
      c.fill();
      c.save();
      c.clip();
      c.beginPath();
      this.trace(c, true);
      c.lineWidth = 3;
      c.strokeStyle = dark ? 'rgba(236,246,255,.36)' : 'rgba(255,255,255,.85)';
      c.stroke();
      c.lineWidth = 1.5;
      c.strokeStyle = dark ? 'rgba(214,232,248,.75)' : 'rgba(98,140,178,.62)';
      c.stroke();
      c.restore();
    }
  }

  /* ── 물 전체 ─────────────────────────────────── */
  class Water {
    constructor(st) {
      this.st = st;
      this.pools = new Map();
      this.clear();
    }
    clear() {
      this.pools.clear();
      this.drops = []; // 허공을 나는 물방울
      this.runs = []; // 검색창 모서리를 타고 내려가는 물
      this.hangs = []; // 아래에 맺힌 물
      this.beads = []; // 검색창 앞면에 튄 물
      this.rings = []; // 바닥 물에 번지는 동그라미
      this.face = 0; // 앞면에 물이 튀는 정도 (비 장면이 정한다)
    }
    save() {
      const out = {};
      for (const [g, p] of this.pools) if (p.wet > 30) out[g.id] = Array.from({ length: 64 }, (_, i) => +p.h[Math.round((i / 63) * (p.n - 1))].toFixed(1));
      return out;
    }
    restore(saved) {
      this.had = false;
      for (const g of this.st.grounds) {
        const old = saved?.[g.id];
        if (!old?.length) continue;
        const p = this.pool(g);
        p.h = resample(Float32Array.from(old), p.n);
        if (p.wet > (p.n * DX) * 1.2) this.had = true;
      }
    }
    layout() {
      for (const p of this.pools.values()) p.layout();
      this.hangs = this.hangs.filter((h) => h.x > 4 && h.x < this.st.W - 4);
      this.beads = this.beads.filter((b) => b.x < this.st.W - 6);
    }
    shift(dx, dy) {
      N.slide(this.drops, dx, dy);
      if (dx) this.pools.get(this.st.floor)?.layout();
    }
    pool(g) {
      let p = this.pools.get(g);
      if (!p) this.pools.set(g, (p = new Pool(this.st, g)));
      return p;
    }
    idle() {
      if (this.drops.length || this.runs.length || this.hangs.length || this.beads.length) return false;
      for (const p of this.pools.values()) if (p.wet > 1) return false;
      return true;
    }

    /** 빗방울이 면에 떨어짐. vol은 물의 양 */
    hit(x, vol, g = this.st.bar, pow = 1) {
      const y = g.top(x);
      if (g.depth && g.depth(x) > 1.5) {
        // 눈이나 모래 위에서는 스며든다
        if (this.st.snow?.thaw) return this.st.snow.thaw.melt(x, vol, g);
        if (Math.random() < 0.3) this.spray(x, y - 1, 1, 0.4);
        return;
      }
      const p = this.pool(g);
      const deep = p.at(x);
      p.add(x, vol, (deep > 2 ? 46 : 14) * pow);
      const n = Math.random() < (deep > 1 ? 0.75 : 0.45) ? 1 + ((rand() * 2.4 * pow) | 0) : 0;
      if (n && this.drops.length < 190) this.spray(x, y - deep - 1, n, 0.55 * pow);
    }
    /** 작은 물방울이 튐 */
    spray(x, y, n = 3, pow = 1, push = 0) {
      for (let i = 0; i < n && this.drops.length < 260; i++) {
        const a = -Math.PI / 2 + rand(-0.95, 0.95);
        const v = rand(70, 190) * pow;
        this.drops.push({ x, y, vx: Math.cos(a) * v + push, vy: Math.sin(a) * v - 20, r: rand(0.6, 1.35) * Math.min(1.25, 0.7 + pow * 0.4) });
      }
    }
    /** 쓸려 날아간 물. vol만큼을 물방울로 나눈다 */
    fling(x, y, vol, vx, lift) {
      // 조금씩 모았다가 굵은 방울 하나와 잔방울 한둘로 튄다
      this.owe = Math.min(90, (this.owe || 0) + vol);
      while (this.owe > 15 && this.drops.length < 130) {
        const v = Math.min(this.owe, rand(15, 34));
        this.owe -= v;
        const r = clamp(Math.sqrt((v * 0.55) / Math.PI), 1, 2.7);
        const push = vx * rand(0.25, 0.75);
        const up = rand(30, 80 + Math.abs(vx) * 0.17) * lift;
        this.drops.push({ x: x + rand(-4, 4), y: y - rand(4), vx: push + rand(-30, 30), vy: -up, r });
        for (let i = (Math.random() * 2.4) | 0; i > 0; i--) this.drops.push({ x: x + rand(-6, 6), y: y - rand(5), vx: push * rand(0.7, 1.2) + rand(-46, 46), vy: -up * rand(0.6, 1.35), r: rand(0.55, 1.05) });
      }
    }
    drip(x, y, r, vy = 0, vx = 0) {
      if (this.drops.length < 300) this.drops.push({ x, y, vx, vy, r });
    }
    sweep(s) {
      for (const p of this.pools.values()) p.sweep(s);
      this.rub((x, y, r) => N.gap(s, x, y) < r, s.vx);
    }
    /** 맺힌 물방울과 흐르는 물줄기를 닦아 낸다. near는 손에 닿았는지 알려 주는 함수 */
    rub(near, vx = 0) {
      const { st } = this;
      const off = (x, y, m) => this.drip(x, y, clamp(Math.sqrt((m * 0.5) / Math.PI), 0.7, 2.2), 20, clamp(vx * 0.12, -120, 120));
      this.beads = this.beads.filter((b) => !near(b.x, b.y, 11 + b.r));
      this.hangs = this.hangs.filter((h) => {
        if (!near(h.x, st.arcBottom(h.x) + 3, 13)) return true;
        off(h.x, st.arcBottom(h.x) + 4, h.m); // 닦인 물은 한 방울로 떨어진다
        return false;
      });
      this.runs = this.runs.filter((r) => {
        const q = this.rim(r.side, r.s);
        if (!near(q.x, q.y, 13)) return true;
        off(q.x + q.nx * 3, q.y + q.ny * 3, r.m);
        return false;
      });
    }
    /** 마우스를 가만히 대고 있어도 그 자리에는 물이 고이지 않는다 */
    hold(dt) {
      const { st } = this;
      const { x, y } = st.ptr;
      if (st.drag || x < -8e3 || st.behind(x + st.rect.left, y + st.rect.top)) return;
      for (const p of this.pools.values()) if (p.near(x, y)) p.wipe(x, Math.min(1, dt * 14));
      this.rub((a, b, r) => (a - x) ** 2 + (b - y) ** 2 < (r - 3) ** 2);
    }

    /** 검색창 끝을 타고 내려가는 길. s는 지나온 길이 */
    rim(side, s) {
      const { W, H, rad } = this.st;
      const r1 = side ? rad[1] : rad[0];
      const r2 = side ? rad[2] : rad[3];
      const sg = side ? 1 : -1;
      const ex = side ? W : 0;
      const t0 = r1 > 1 ? Math.asin(0.58) : Math.PI / 2;
      const l1 = r1 * (Math.PI / 2 - t0);
      const l2 = Math.max(0, H - r1 - r2);
      const l3 = (r2 * Math.PI) / 2;
      if (s < l1) {
        const t = t0 + s / r1;
        return { x: ex - sg * (r1 - r1 * Math.sin(t)), y: r1 - r1 * Math.cos(t), nx: sg * Math.sin(t), ny: -Math.cos(t), g: Math.sin(t) };
      }
      s -= l1;
      if (s < l2) return { x: ex, y: r1 + s, nx: sg, ny: 0, g: 1 };
      s -= l2;
      if (s < l3) {
        const t = s / r2;
        return { x: ex - sg * (r2 - r2 * Math.cos(t)), y: H - r2 + r2 * Math.sin(t), nx: sg * Math.cos(t), ny: Math.sin(t), g: Math.cos(t) };
      }
      s -= l3;
      return { x: ex - sg * (r2 + s), y: H, nx: 0, ny: 1, g: 0, flat: s };
    }
    run(side, vol) {
      if (this.runs.length < 24) this.runs.push({ side, s: 0, v: 26, m: vol, stop: rand(1, 26) });
    }
    hang(x, m) {
      x = clamp(x, this.st.rad[3] * 0.55 + 3, this.st.W - this.st.rad[2] * 0.55 - 3);
      const near = this.hangs.find((h) => Math.abs(h.x - x) < 9);
      if (near) {
        near.x = lerp(near.x, x, m / (near.m + m));
        near.m += m;
      } else if (this.hangs.length < 22) this.hangs.push({ x, m, most: rand(26, 40), p: rand(TAU) });
    }

    step(dt) {
      const { st } = this;
      this.hold(dt);
      if ((this.beat = ((this.beat || 0) + 1) % 8) === 0) for (const p of this.pools.values()) if (p.g.silt) p.rebed();
      for (const p of this.pools.values()) p.step(dt);

      for (let i = this.runs.length - 1; i >= 0; i--) {
        const r = this.runs[i];
        const q = this.rim(r.side, r.s);
        const top = 46 + r.m * 5;
        r.v += (520 * q.g - (r.v * 520) / top) * dt;
        if (q.flat !== undefined) r.v = Math.max(0, r.v - 420 * dt);
        r.s += Math.max(q.flat === undefined ? 14 : 0, r.v) * dt;
        // 앞선 물줄기를 따라잡으면 합쳐진다
        const o = this.runs.find((k) => k !== r && k.side === r.side && k.s > r.s && k.s - r.s < 5);
        if (o) {
          o.m += r.m;
          o.v = Math.max(o.v, r.v);
          this.runs.splice(i, 1);
        } else if (q.flat !== undefined && (q.flat > r.stop || r.v < 3)) {
          this.hang(q.x, r.m);
          this.runs.splice(i, 1);
        }
      }

      for (let i = this.hangs.length - 1; i >= 0; i--) {
        const h = this.hangs[i];
        if (h.m >= h.most) {
          h.neck = (h.neck || 0) + dt * 5.5; // 목이 가늘어지다 끊어진다
          if (h.neck >= 1) {
            const m = h.m * 0.8;
            this.drip(h.x, st.arcBottom(h.x) + Math.sqrt(h.m) * 1.9, Math.min(3.4, Math.sqrt(m / Math.PI)), 30);
            h.m -= m;
            h.neck = 0;
            h.most = rand(26, 40);
          }
        } else h.m -= dt * 0.5;
        if (h.m < 1.2) this.hangs.splice(i, 1);
      }

      this.stepBeads(dt);

      for (let i = this.drops.length - 1; i >= 0; i--) {
        const d = this.drops[i];
        const y0 = d.y;
        d.vy += FALL * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.vx *= 1 - dt * 0.5;
        if (d.vy > 0) {
          const g = this.land(d.x, y0, d.y);
          if (g) {
            const vol = d.r * d.r * Math.PI;
            if (g.depth && g.depth(d.x) > 1.5) {
              /* 눈·모래에 스며든다 */
            } else {
              const p = this.pool(g);
              const deep = p.at(d.x);
              p.add(d.x, vol, clamp(d.vy * 0.04 * d.r, 4, 70));
              if (d.r > 1.5 && d.vy > 260) this.spray(d.x, g.top(d.x) - deep - 1, 2 + ((d.r * 1.4) | 0), 0.75);
            }
            this.drops.splice(i, 1);
            continue;
          }
          // 검색창 앞면에 튀면 맺힌다
          if (this.face && d.x > 8 && d.x < st.W - 8 && d.y > 5 && y0 < st.H - 5 && d.y < st.H && Math.random() < 0.12) {
            this.bead(d.x, d.y, d.r);
            this.drops.splice(i, 1);
            continue;
          }
        }
        if (d.y > st.view.b + 30 || d.x < st.view.l - 60 || d.x > st.view.r + 60) this.drops.splice(i, 1);
      }
    }
    /** 고인 물의 겉면까지 셈해 떨어질 곳을 찾는다 */
    land(x, y0, y1) {
      for (const g of this.st.grounds) {
        if (!g.has(x)) continue;
        const y = g.top(x) - (this.pools.get(g)?.at(x) || 0);
        if (y0 <= y + 2 && y1 >= y) return g;
      }
      return null;
    }

    bead(x, y, r) {
      const { st } = this;
      if (this.beads.length > (!st.still ? 26 : 16) || y < 6 || y > st.H - 3 || x < 6 || x > st.W - 6) return;
      this.beads.push({ x, y, r, vy: 0, go: false, slip: rand(2.1, 2.9), t: 0 });
    }
    stepBeads(dt) {
      const { st, beads } = this;
      // 빗방울이 앞면에 튄다. 우산 아래는 빼고
      if (this.face && Math.random() < this.face * dt) {
        const x = rand(8, st.W - 8);
        const y = rand(8, st.H * 0.8);
        if (!st.shaded(x, y, st.slant || 0)) this.bead(x, y, rand(0.8, 2));
      }
      for (let i = beads.length - 1; i >= 0; i--) {
        const b = beads[i];
        b.t += dt;
        b.r -= dt * 0.02;
        if (b.r > b.slip) b.go = true;
        if (b.go) {
          // 미끄러지다 멈칫하기를 되풀이한다
          const grip = 0.5 + 0.5 * noise(b.y * 0.12 + b.slip * 20);
          b.vy += ((b.r - 0.9) * 62 * grip - b.vy) * ease(dt, 7);
          b.y += b.vy * dt;
          b.x += (noise(b.y * 0.09 + b.slip * 7) - 0.5) * b.vy * dt * 0.5;
          b.r -= dt * b.vy * 0.0016; // 지나간 자리에 조금씩 남긴다
          for (let k = beads.length - 1; k >= 0; k--) {
            const o = beads[k];
            if (o === b || Math.hypot(o.x - b.x, o.y - b.y) > (o.r + b.r) * 1.05) continue;
            b.r = Math.min(3.6, Math.cbrt(b.r ** 3 + o.r ** 3));
            beads.splice(k, 1);
            if (k < i) i--;
          }
          if (b.r < 1.2 && b.vy < 3) b.go = false;
        }
        if (b.y > st.arcBottom(b.x) - 1.5) {
          this.hang(b.x, b.r * b.r * 3.4);
          beads.splice(i, 1);
        } else if (b.r < 0.5) beads.splice(i, 1);
      }
    }

    draw(c) {
      const { st } = this;
      const dark = st.outDark;
      const bead = N.dropSprite(dark);
      for (const p of this.pools.values()) p.draw(c);

      const face = N.dropSprite(st.boxDark);
      for (const b of this.beads) {
        const k = 1 + clamp(b.vy / 120, 0, 0.5);
        c.drawImage(face, b.x - b.r, b.y - b.r * k, b.r * 2, b.r * 2 * k);
      }
      for (const r of this.runs) {
        const q = this.rim(r.side, r.s);
        const t = clamp(Math.sqrt(r.m) * 0.62, 1.6, 4);
        c.save();
        c.translate(q.x + q.nx * t * 0.35, q.y + q.ny * t * 0.35);
        c.rotate(Math.atan2(q.ny, q.nx) + Math.PI / 2);
        c.scale(1 + clamp(r.v / 160, 0, 0.9), 1);
        c.drawImage(bead, -t, -t, t * 2, t * 2);
        c.restore();
      }
      const ink = dark ? 'rgba(206,226,244,.75)' : 'rgba(108,146,182,.78)';
      const fill = dark ? 'rgba(170,198,224,.42)' : 'rgba(170,200,224,.72)';
      for (const h of this.hangs) {
        const y = st.arcBottom(h.x) - 0.4;
        const k = clamp(h.m / h.most, 0, 1.2);
        const w = Math.sqrt(h.m) * 0.86;
        const l = w * (0.55 + 0.75 * k) + (h.neck || 0) * w * 0.75;
        const waist = w * (1 - 0.45 * (h.neck || 0));
        c.beginPath();
        c.moveTo(h.x - w * 1.12, y);
        c.bezierCurveTo(h.x - waist * 0.7, y + l * 0.12, h.x - w * 0.86, y + l * 0.44, h.x - w * 0.62, y + l * 0.8);
        c.bezierCurveTo(h.x - w * 0.4, y + l * 1.1, h.x + w * 0.4, y + l * 1.1, h.x + w * 0.62, y + l * 0.8);
        c.bezierCurveTo(h.x + w * 0.86, y + l * 0.44, h.x + waist * 0.7, y + l * 0.12, h.x + w * 1.12, y);
        c.fillStyle = fill;
        c.fill();
        c.strokeStyle = ink;
        c.lineWidth = 0.9;
        c.stroke();
        c.fillStyle = 'rgba(255,255,255,.9)';
        c.beginPath();
        c.ellipse(h.x - w * 0.28, y + l * 0.62, w * 0.16, w * 0.24, 0.3, 0, TAU);
        c.fill();
      }
      for (const d of this.drops) {
        const v = Math.hypot(d.vx, d.vy);
        const k = 1 + clamp((v - 160) / 900, 0, 0.8);
        if (d.r < 1.1 || k < 1.1) {
          c.drawImage(bead, d.x - d.r, d.y - d.r, d.r * 2, d.r * 2);
          continue;
        }
        c.save();
        c.translate(d.x, d.y);
        c.rotate(Math.atan2(d.vy, d.vx) - Math.PI / 2);
        c.drawImage(bead, -d.r / Math.sqrt(k), -d.r * k, (d.r * 2) / Math.sqrt(k), d.r * 2 * k);
        c.restore();
      }
    }
  }

  N.Pool = Pool;
  N.Water = Water;
})();

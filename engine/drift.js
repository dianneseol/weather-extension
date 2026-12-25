/* 날씨 검색창 엔진 — 쌓이는 것(눈과 모래)의 두께
 *
 * 면을 3px 칸으로 나눠 칸마다 두께를 들고 있습니다. 가파르면 무너져 내리고,
 * 손이 지나가면 깎여 앞쪽에 둔덕(ridge)으로 밀려갑니다.
 */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N || N.Drift) return;
  const { clamp, lerp, noise, resample, rand } = N.u;
  const DX = 3;

  class Drift {
    /**
     * o.cap(x, e, D) : 그 자리에 쌓일 수 있는 두께. e는 가까운 끝까지의 거리
     * o.silt : 다른 것들의 바닥이 되는 층(모래)이면 true
     * o.steep : 견디는 기울기, o.flow : 무너지는 빠르기, o.inset : 둥근 모서리에서 비워 둘 비율
     */
    constructor(st, g, o) {
      this.st = st;
      this.g = g;
      this.o = o;
      this.seed = rand(99);
      this.floor = g === st.floor;
      this.dx = DX;
      this.ridge = null;
      this.lay = [0, -1]; // 둔덕이 놓인 칸의 범위
      this.layout();
      g[o.silt ? 'silt' : 'depth'] = (x) => this.at(x);
    }
    /** 이것이 놓이는 바닥의 높이 */
    under(x) {
      return this.o.silt ? this.g.raw(x) : this.g.base(x);
    }
    /** 두께를 적어 두고 되살린다 */
    pack(len) {
      return Array.from({ length: len }, (_, i) => +this.d[Math.round((i / (len - 1)) * (this.n - 1))].toFixed(1));
    }
    unpack(list) {
      return resample(Float32Array.from(list), this.n);
    }
    layout() {
      const { g, o } = this;
      this.x0 = g.x0 + g.a * o.inset;
      this.x1 = g.x1 - g.b * o.inset;
      const n = Math.max(8, Math.round((this.x1 - this.x0) / DX) + 1);
      if (n !== this.n) {
        this.n = n;
        this.d = resample(this.d, n);
        this.hid = resample(this.hid, n);
        this.over = new Float32Array(n);
        this.cap = new Float32Array(n);
        this.base = new Float32Array(n);
        this.lay = [0, -1];
        this.ridge = null;
      }
      const w = this.x1 - this.x0;
      for (let i = 0; i < n; i++) {
        const x = this.x0 + i * DX;
        this.base[i] = this.under(x);
        this.cap[i] = Math.max(0, o.cap(x - this.x0, Math.min(x - this.x0, w - (x - this.x0)), this));
      }
    }
    /** 바닥이 옮겨 가거나 얼음이 자랐을 때 딛는 높이를 다시 잰다 */
    rebase() {
      const { g, o } = this;
      this.x0 = g.x0 + g.a * o.inset;
      this.x1 = g.x1 - g.b * o.inset;
      for (let i = 0; i < this.n; i++) this.base[i] = this.under(this.x0 + i * DX);
    }
    idx(x) {
      return Math.round((x - this.x0) / DX);
    }
    at(x) {
      const p = (x - this.x0) / DX;
      if (p < 0 || p > this.n - 1) return 0;
      const i = Math.min(this.n - 2, p | 0);
      const { d, over } = this;
      return lerp(d[i] + over[i], d[i + 1] + over[i + 1], p - i);
    }
    fill(k) {
      for (let i = 0; i < this.n; i++) this.d[i] = this.st.shaded(this.x0 + i * DX, this.base[i] - 2) ? 0 : this.cap[i] * k;
    }
    /** vol만큼을 half 너비에 걸쳐 둔덕 모양으로 더한다 */
    put(x, vol, half = 8) {
      const a = Math.max(0, this.idx(x - half));
      const b = Math.min(this.n - 1, this.idx(x + half));
      if (b < a) return;
      let sum = 0;
      for (let i = a; i <= b; i++) sum += Math.max(0.02, 1 - ((this.x0 + i * DX - x) / half) ** 2);
      const k = vol / DX / sum;
      for (let i = a; i <= b; i++) this.d[i] += k * Math.max(0.02, 1 - ((this.x0 + i * DX - x) / half) ** 2);
    }

    step(dt, rate) {
      const { n, d, over, cap, base, hid, st, o } = this;
      // 우산 아래에는 내리지 않는다. 이미 있던 것도 천천히 사그라든다
      const turn = (this.turn = ((this.turn || 0) + 1) % 5);
      if (!turn) {
        const any = st.umb?.on && !o.silt;
        const T = dt * 5;
        for (let i = 0; i < n; i++) {
          const cover = any && st.shaded(this.x0 + i * DX, base[i] - 3, st.slant || 0);
          hid[i] = cover ? Math.min(1, hid[i] + T * 1.6) : Math.max(0, hid[i] - T * 0.8);
          if (hid[i] > 0.5) d[i] = Math.max(0, d[i] - (d[i] * 0.075 + 0.14) * T);
          else if (rate && d[i] < cap[i]) d[i] += rate * T * Math.min(1, (1 - d[i] / cap[i]) * 2.2 + 0.06);
          else if (d[i] > cap[i] * 1.6 + 2) d[i] -= (d[i] - cap[i] * 1.6 - 2) * T * 0.05; // 쌓인 무게에 눌려 꺼진다
        }
      }
      // 가파른 곳은 무너진다
      const lim = o.steep * DX;
      const f = o.flow;
      this.odd = !this.odd;
      for (let q = 0; q < n - 1; q++) {
        const i = this.odd ? q : n - 2 - q;
        const ha = d[i] + over[i] - base[i];
        const hb = d[i + 1] + over[i + 1] - base[i + 1];
        const diff = ha - hb;
        if (diff > lim) {
          const m = Math.min(d[i], (diff - lim) * f);
          d[i] -= m;
          d[i + 1] += m;
        } else if (diff < -lim) {
          const m = Math.min(d[i + 1], (-diff - lim) * f);
          d[i + 1] -= m;
          d[i] += m;
        }
      }
      if (o.soft) {
        // 잔 요철은 서서히 둥글어진다
        const k = o.soft * dt;
        let prev = d[0];
        for (let i = 1; i < n - 1; i++) {
          const v = d[i];
          if (v > 0.4) d[i] += k * (prev + d[i + 1] - 2 * v);
          prev = v;
        }
      }
      if (!this.floor) this.edge();
      if (this.ridge && st.time - this.ridge.t > 0.14) this.release();
    }
    /** 검색창 끝에서 넘친 것은 떨어진다 */
    edge() {
      const { n, d, cap, o } = this;
      for (const i of [0, n - 1]) {
        const most = Math.max(1.2, cap[i] * 1.5 + 0.8);
        if (d[i] <= most) continue;
        const v = (d[i] - most) * DX;
        d[i] = most;
        o.spill?.(i ? this.x1 : this.x0, this.base[i] - 2, i ? 1 : -1, v);
      }
    }

    /* 손으로 밀기 */
    /** 손(반지름 R)이 쌓인 것에 닿았는지 */
    touches(x, y, R = 11) {
      if (x < this.x0 - 4 || x > this.x1 + 4) return false;
      const b = this.under(clamp(x, this.g.x0, this.g.x1));
      const t = this.at(x);
      return t > 0.6 && y + R > b - t && y < b + (this.floor ? 90 : 13);
    }
    /** 손끝 깊이까지 깎아 낸 양을 돌려준다 */
    cut(x, y, dir, R = 11) {
      const { d, n, base, o } = this;
      const c = this.idx(x);
      let sum = 0;
      for (let j = -3; j <= 1; j++) {
        const i = c + j * dir;
        if (i < 0 || i >= n) continue;
        const deep = clamp(y + R - (base[i] - d[i]), 0, d[i] - o.keep);
        if (deep <= 0) continue;
        const m = deep * 0.5;
        d[i] -= m;
        sum += m;
      }
      return sum * DX;
    }
    /** 밀려가는 둔덕을 겉모습에 얹는다 */
    shape() {
      const { over, n, ridge: r, o } = this;
      for (let i = this.lay[0]; i <= this.lay[1]; i++) over[i] = 0;
      this.lay = [0, -1];
      if (!r || r.vol < 0.5) return;
      const L = Math.max(7, Math.sqrt(r.vol / (0.56 * o.pile)));
      const H = L * o.pile;
      const c = this.idx(r.x);
      const m = Math.ceil(L / DX) + 3;
      const lo = clamp(r.dir > 0 ? c - 3 : c - m, 0, n - 1);
      const hi = clamp(r.dir > 0 ? c + m : c + 3, 0, n - 1);
      let sum = 0;
      for (let i = lo; i <= hi; i++) {
        const s = ((this.x0 + i * DX - r.x) * r.dir) / L; // 손에서 앞쪽으로 0 → 1
        const v = s < -0.25 || s > 1 ? 0 : s < 0.22 ? (s + 0.25) / 0.47 : 1 - ((s - 0.22) / 0.78) ** 1.5;
        over[i] = H * v * (0.9 + 0.2 * noise(i * 0.8 + this.seed));
        sum += over[i];
      }
      const k = sum ? r.vol / DX / sum : 0;
      for (let i = lo; i <= hi; i++) over[i] *= Math.min(1.6, k);
      this.lay = [lo, hi];
    }
    /** 손을 떼면 둔덕이 그 자리에 남는다 */
    release() {
      const { over, d } = this;
      for (let i = this.lay[0]; i <= this.lay[1]; i++) {
        d[i] += over[i];
        over[i] = 0;
      }
      this.lay = [0, -1];
      this.ridge = null;
    }

    /** 가로선이 없는 페이지에서 띄운 바닥은 아래쪽이 스르르 옅어지게 해서 떠 보이지 않게 한다 */
    skirt(c, rgb) {
      const { st, g } = this;
      if (!this.floor || !st.lift || st.ledge || st.filled) return;
      const f = c.createLinearGradient(0, g.y, 0, g.y + 30);
      f.addColorStop(0, `rgba(${rgb},.95)`);
      f.addColorStop(0.35, `rgba(${rgb},.5)`);
      f.addColorStop(1, `rgba(${rgb},0)`);
      c.fillStyle = f;
      c.fillRect(g.x0, g.y - 1, g.w, 31);
    }

    /** 윗선을 따라가는 길 */
    line(c, first = true) {
      const { d, over, base, n, x0 } = this;
      let px = x0;
      let py = base[0] - d[0] - over[0];
      if (first) c.moveTo(px, py);
      else c.lineTo(px, py);
      for (let i = 1; i < n; i++) {
        const x = x0 + i * DX;
        const y = base[i] - d[i] - over[i];
        c.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
        px = x;
        py = y;
      }
      c.lineTo(px, py);
    }
    body(c) {
      const { base, n, x0, g } = this;
      c.beginPath();
      const low = g.y + (this.st.lift ? 0 : 3);
      const flat = this.floor && !(g.silt && !this.o.silt); // 모래가 깔려 있으면 그 윗면을 따라 덮는다
      if (flat) c.moveTo(x0 - 2, low);
      else c.moveTo(x0, base[0]);
      this.line(c, false);
      if (flat) c.lineTo(this.x1 + 2, low);
      else for (let i = n - 1; i >= 0; i -= 2) c.lineTo(x0 + i * DX, base[i] + 0.6);
      c.closePath();
    }
  }

  Drift.DX = DX;
  N.Drift = Drift;
})();

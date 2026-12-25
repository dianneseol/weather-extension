/* 날씨 검색창 엔진 — 황사: 검색창 위와 화면 아래 구석에 쌓이는 모래, 바람에 날리는 먼지
 *
 * 모래는 눈과 달리 뭉치지 않습니다. 밀면 둔덕이 앞으로 무너져 내리고, 끝에 다다르면 줄줄 쏟아집니다.
 * 화면 모서리에 끼는 모래는 Glass(dust)가 맡고, 거기서 쓸려 떨어진 알갱이가 이곳에 쌓입니다.
 */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N || N.Sand) return;
  const { clamp, lerp, rand, noise, sprite } = N.u;
  const { DX } = N.Drift;

  const speckle = (dark) =>
    sprite(dark ? 'sand-d' : 'sand-l', 96, 96, (c) => {
      for (let i = 0; i < 1500; i++) {
        c.fillStyle = dark ? ['rgba(236,206,150,.55)', 'rgba(70,52,28,.55)'][i % 2] : ['rgba(255,240,206,.75)', 'rgba(140,98,46,.42)', 'rgba(176,130,70,.45)'][i % 3];
        const s = rand(0.5, 1.15);
        c.fillRect(rand(96), rand(96), s, s);
      }
    }, 2);

  class Sand {
    name = 'sand';
    /** rest면 황사가 그친 뒤 깔려 남은 모래다. wet이면 비에 젖어 있다 */
    constructor(st, wx, saved, { rest = false, wet = false } = {}) {
      this.rest = rest;
      this.wet = wet;
      this.st = st;
      st.sand = this;
      this.level = clamp(wx.level ?? 0.7, 0.2, 1);
      this.wind = clamp(wx.windX || 0.2, -1, 1);
      this.grains = [];
      this.dust = [];
      this.heap = saved?.heap ?? 0;
      this.drifts = new Map();
      for (const g of st.grounds)
        this.drifts.set(
          g,
          new N.Drift(st, g, {
            cap: (x, e) => this.cap(g, x, e),
            inset: 0.3,
            silt: true,
            steep: wet ? 0.3 : 0.62,
            flow: 0.2,
            keep: 0.25,
            pile: 0.44,
            spill: (x, y, dir, v) => this.pour(x + dir * 2, y, dir * 16, v),
          })
        );
      this.layout();
      const start = rest ? 0 : st.live ? 0.04 : 1;
      this.drifts.get(st.bar).fill(0.55 * start);
      this.drifts.get(st.floor).fill(clamp(0.42 + this.heap, 0, 1) * start);
      // 전에 쌓였던 모래는 그대로 남아 있다
      for (const [g, D] of this.drifts) if (saved?.bank?.[g.id]) D.unpack(saved.bank[g.id]).forEach((v, i) => (D.d[i] = Math.max(D.d[i], v)));
    }
    leave() {
      for (const g of this.st.grounds) g.silt = null;
      if (this.st.sand === this) this.st.sand = null;
    }
    cap(g, x, e) {
      const { st } = this;
      if (this.rest) return g === st.bar ? 9 : 80;
      const k = lerp(0.6, 1, this.level);
      if (g === st.bar) return (!st.still ? 6 : 4) * k * (0.45 + 0.85 * noise(x * 0.02 + 5)) * Math.min(1, e / 16);
      const lee = 1 + (x > g.w / 2 ? this.wind : -this.wind) * 0.45; // 바람이 막히는 구석에 더 쌓인다
      const wide = clamp(g.w * 0.13, 90, 260) * lee;
      return Math.min(st.clear(x + g.x0), k * ((st.busy ? 2 : 4.5) * (0.4 + noise(x * 0.013 + 9)) + (st.busy ? 22 : 48) * lee * Math.max(0, 1 - e / wide) ** 1.5));
    }
    layout() {
      for (const D of this.drifts.values()) D.layout();
      const v = this.st.view;
      const want = this.rest ? 0 : Math.round((this.st.busy ? 0.7 : 1) * clamp(((v.r - v.l) * (v.b - v.t)) / 1e6, 0.1, 3) * 46 * this.level * (this.st.calm ? 0.3 : 1));
      while (this.dust.length < want) this.dust.push(this.fleck({}, true));
      this.dust.length = want;
    }
    shift(dx, dy) {
      N.slide(this.grains, dx, dy);
      N.slide(this.dust, dx, dy);
      this.drifts.get(this.st.floor).rebase();
    }
    /** 창에 끼었던 모래가 빗물을 타고 구석으로 흘러내린다 */
    wash(k) {
      const v = this.st.view;
      for (let i = 0; i < 170 * k; i++) {
        const left = i % 2;
        this.toss(left ? v.l + rand(3, 120) : v.r - rand(3, 120), rand(v.t, this.st.low - 20), 0, rand(0, 90));
        const b = this.grains[this.grains.length - 1];
        if (b) b.v = 13;
      }
    }
    /** 바람에 날리는 먼지 */
    fleck(f, first) {
      const v = this.st.view;
      const d = Math.sign(this.wind) || 1;
      f.x = first ? rand(v.l, v.r) : d > 0 ? v.l - rand(40) : v.r + rand(40);
      f.y = rand(v.t, this.st.low);
      f.v = d * rand(70, 260) * (0.6 + Math.abs(this.wind));
      f.vy = rand(4, 22);
      f.r = rand(0.5, 1.2);
      f.p = rand(9);
      f.ux = f.uy = 0;
      f.a = rand(0.25, 0.7);
      return f;
    }
    toss(x, y, vx, vy) {
      if (this.grains.length < 520) this.grains.push({ x, y, vx, vy, r: rand(0.7, 1.35), c: (Math.random() * 3) | 0 });
    }
    pour(x, y, vx, vol) {
      this.owe = (this.owe || 0) + vol;
      while (this.owe > 2.6) {
        this.owe -= 2.6;
        this.toss(x + rand(-2, 2), y + rand(-1.5, 1.5), vx + rand(-14, 14), rand(-8, 20));
      }
    }
    sweep(s) {
      const dir = Math.sign(s.x1 - s.x0);
      const v = Math.hypot(s.vx, s.vy);
      if (v > 60)
        for (const f of this.dust) {
          const d = N.gap(s, f.x, f.y);
          if (d > 90) continue;
          const k = Math.min(1, s.dt * 8) * (1 - d / 90);
          f.ux += clamp(s.vx, -900, 900) * k * 0.6;
          f.uy += clamp(s.vy, -900, 900) * k * 0.6;
        }
      // 젖은 모래와 눈에 덮인 모래는 쓸리지 않는다
      if (dir && !this.wet) for (const D of this.drifts.values()) if (!(D.g.depth && D.g.depth(clamp(s.x1, D.x0, D.x1)) > 2)) this.plow(D, s, dir);
    }
    plow(D, s, dir) {
      const { st } = this;
      const n = Math.max(1, Math.ceil(Math.abs(s.x1 - s.x0) / DX));
      const fast = clamp((Math.abs(s.vx) - 700) / 1600, 0, 0.8);
      for (let q = 1; q <= n; q++) {
        const x = lerp(s.x0, s.x1, q / n);
        const y = lerp(s.y0, s.y1, q / n);
        if (!D.touches(x, y)) {
          const r = D.ridge;
          if (r && !D.floor && (x < D.x0 || x > D.x1) && r.vol > 2) {
            this.pour(dir > 0 ? D.x1 + 3 : D.x0 - 3, D.g.y - 2, clamp(s.vx * 0.3, -300, 300), Math.min(260, r.vol));
            D.ridge = null;
          }
          continue;
        }
        let r = D.ridge;
        if (r && (r.dir !== dir || (x - r.x) * dir < -8 || (x - r.x) * dir > 60)) {
          D.shape();
          D.release();
          r = null;
        }
        r ??= D.ridge = { x, dir, vol: 0, run: 0, t: st.time };
        const got = D.cut(x, y, dir, 9);
        r.x = x;
        r.t = st.time;
        const thrown = got * fast;
        if (thrown > 1.5) for (let i = 0; i < Math.min(3, thrown / 6 + Math.random()); i++) this.toss(x + dir * 8, D.g.top(x) - 3, s.vx * rand(0.1, 0.45), -rand(20, 190));
        r.vol += got - thrown;
        // 모래는 뭉치지 않아 높이 쌓인 만큼 손 옆으로 흘러 뒤에 남는다
        const most = D.floor ? 900 : 130;
        if (r.vol > most) {
          D.put(x - dir * 13, r.vol - most, 9);
          r.vol = most;
        }
      }
      D.shape();
    }
    step(dt) {
      const { st } = this;
      for (const [g, D] of this.drifts) D.step(dt, this.rest ? 0 : (g === st.bar ? 0.03 : 0.16) * this.level);
      if (this.wet) {
        // 검색창 위의 모래는 빗물에 쓸려 양 끝으로 쏟아진다
        const D = this.drifts.get(st.bar);
        const k = Math.min(1, dt * 0.45);
        for (const side of [0, 1]) {
          let sum = 0;
          for (let i = side ? D.n >> 1 : 0; i < (side ? D.n : D.n >> 1); i++) {
            sum += D.d[i] * k * DX;
            D.d[i] -= D.d[i] * k;
          }
          if (sum > 0.02) this.pour(side ? st.W + 2 : -2, 5, side ? 14 : -14, sum);
        }
      }
      const drag = Math.exp(-dt * 1.8);
      for (const f of this.dust) {
        f.ux *= drag;
        f.uy *= drag;
        f.x += (f.v * (0.8 + 0.4 * Math.sin(st.time * 0.7 + f.p)) + f.ux) * dt;
        f.y += (f.vy + Math.sin(st.time * 1.7 + f.p) * 14 + f.uy) * dt;
        const v = st.view;
        if (f.x > v.r + 50 || f.x < v.l - 50 || f.y > st.low || f.y < v.t - 30) this.fleck(f);
      }
      const { grains } = this;
      for (let i = grains.length - 1; i >= 0; i--) {
        const b = grains[i];
        const y0 = b.y;
        b.vy += 820 * dt;
        b.vx *= 1 - dt * 1.4;
        b.x += (b.vx + this.wind * 24) * dt;
        b.y += b.vy * dt;
        const hit = b.vy > 0 && st.cross(b.x, y0, b.y);
        if (hit) this.drifts.get(hit.g).put(b.x, b.v || 2.4, b.v ? 11 : 5);
        if (hit || b.y > st.view.b + 10) grains.splice(i, 1);
      }
    }
    typed(x) {
      this.tap(x);
    }
    tap(x) {
      if (this.wet) return;
      const D = this.drifts.get(this.st.bar);
      for (let i = 0; i < 4; i++) if (D.at(x) > 0.6) this.toss(x + rand(-10, 10), -D.at(x) - 1, rand(-50, 50), -rand(30, 110));
    }
    save() {
      return {
        heap: this.rest ? this.heap : +clamp((this.heap || 0) + this.st.time / 200, 0, 0.58).toFixed(2),
        bank: { bar: this.drifts.get(this.st.bar).pack(40), floor: this.drifts.get(this.st.floor).pack(96) },
      };
    }

    back(c) {
      const dark = this.st.outDark;
      c.lineCap = 'round';
      c.strokeStyle = dark ? 'rgba(206,174,116,.5)' : 'rgba(176,132,70,.5)';
      c.lineWidth = 1.1;
      c.beginPath();
      for (const f of this.dust) {
        const vx = f.v + f.ux;
        c.moveTo(f.x, f.y);
        c.lineTo(f.x - vx * 0.022, f.y - (f.vy + f.uy) * 0.022);
      }
      c.stroke();
    }
    mid(c) {
      const dark = this.st.outDark;
      for (const D of this.drifts.values()) {
        const { g } = D;
        const f = c.createLinearGradient(0, g.y - (D.floor ? 70 : 9), 0, g.y + (D.floor ? 0 : 5));
        const damp = this.wet; // 젖은 모래는 짙다
        f.addColorStop(0, damp ? (dark ? '#94754a' : '#cfa973') : dark ? '#c4a068' : '#f0d6a4');
        f.addColorStop(1, damp ? (dark ? '#5e4928' : '#a88049') : dark ? '#7d6239' : '#cfa865');
        D.skirt(c, dark ? '125,98,57' : '214,176,112');
        D.body(c);
        c.fillStyle = f;
        c.fill();
        c.save();
        c.clip();
        const p = c.createPattern(speckle(dark), 'repeat');
        p.setTransform(new DOMMatrix().scale(0.5, 0.5));
        c.fillStyle = p;
        c.fillRect(g.x0, g.y - 130, g.w, 150);
        c.beginPath();
        D.line(c);
        c.lineWidth = D.floor ? 7 : 3;
        c.strokeStyle = dark ? 'rgba(240,214,160,.16)' : 'rgba(255,244,216,.42)';
        c.stroke();
        c.beginPath();
        D.line(c);
        c.lineWidth = 1.4;
        c.strokeStyle = dark ? 'rgba(236,208,152,.5)' : 'rgba(152,108,52,.5)';
        c.stroke();
        c.restore();
      }
    }
    front(c) {
      const col = this.st.outDark ? ['#c9a567', '#a98650', '#e0c188'] : ['#b98d4f', '#94703a', '#d8b276'];
      for (let t = 0; t < 3; t++) {
        c.fillStyle = col[t];
        c.beginPath();
        for (const b of this.grains) if (b.c === t) c.rect(b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
        c.fill();
      }
    }
  }

  N.Sand = Sand;
})();

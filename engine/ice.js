/* 날씨 검색창 엔진 — 한파: 검색창 아래에 자라는 고드름 (화면 모서리의 성에는 Glass가 맡는다) */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N || N.Icicles) return;
  const { TAU, clamp, lerp, rand, pick } = N.u;

  class Icicles {
    name = 'ice';
    constructor(st, wx) {
      this.st = st;
      this.cold = clamp(-(wx.temp ?? -6) / 14, 0.25, 1);
      this.falls = [];
      this.bits = [];
      this.layout();
    }
    layout() {
      const { st } = this;
      const { W } = st;
      if (this.list && Math.abs(this.lastW - W) < 1) return;
      this.lastW = W;
      this.list = [];
      const pad = Math.max(10, st.rad[3] * 0.62);
      const n = Math.round(clamp(W / 46, 3, 14));
      for (let i = 0; i < n; i++) {
        const x = lerp(pad, W - pad, (i + 0.5 + rand(-0.38, 0.38)) / n);
        const max = lerp(9, 27, this.cold) * rand(0.4, 1.1);
        this.list.push({ x, max, len: max * rand(0.72, 1), w: rand(2.4, 4.2), wait: 0, tw: rand(9), sh: 0 });
        if (Math.random() < 0.55) this.list.push({ x: x + rand(5, 9) * pick([-1, 1]), max: max * 0.5, len: max * 0.42, w: 2, wait: 0, tw: rand(9), sh: 0 });
      }
    }
    sweep(s) {
      const { st } = this;
      for (const i of this.list) {
        if (i.wait > 0 || i.len < 4) continue;
        const y = st.arcBottom(i.x);
        if (N.gap(s, i.x, y + i.len * 0.5) > 7) continue;
        i.sh = clamp(s.vx / 900, -0.4, 0.4) || 0.1;
        if (Math.abs(s.vx) > 900) this.snap(i, s.vx * 0.12); // 세게 스치면 부러진다
      }
    }
    shift(dx, dy) {
      N.slide(this.falls, dx, dy);
      N.slide(this.bits, dx, dy);
    }
    snap(i, vx = 0) {
      const y = this.st.arcBottom(i.x);
      this.falls.push({ x: i.x, y, len: i.len, w: i.w, vx: vx + rand(-14, 14), vy: 20, a: 0, va: rand(-1.4, 1.4) - vx * 0.006, tw: i.tw });
      this.shatter(i.x, y + 1, 4);
      i.len = 0.5;
      i.wait = rand(4, 8);
    }
    step(dt) {
      const { st } = this;
      const sun = st.layers.find((l) => l.name === 'sun');
      for (const i of this.list) {
        if (i.wait > 0) {
          i.wait -= dt;
          continue;
        }
        // 해를 가까이 끌어오면 녹아 물방울이 떨어진다
        const warm = sun?.held ? clamp(1.5 - Math.hypot(sun.x - i.x, sun.y - st.H) / 130, 0, 1.5) : 0;
        if (warm > 0.3 && i.len > 3) {
          i.len -= dt * warm * 3.4;
          if (Math.random() < dt * warm * 3) st.water.drip(i.x, st.arcBottom(i.x) + i.len, rand(1.3, 2), 10);
        } else if (i.len < i.max) i.len += dt * i.max * 0.05;
        i.sh *= Math.exp(-dt * 6);
      }
      for (let k = this.falls.length - 1; k >= 0; k--) {
        const f = this.falls[k];
        f.vy += 1300 * dt;
        f.y += f.vy * dt;
        f.x += f.vx * dt;
        f.a += f.va * dt;
        if (f.y + f.len * 0.8 > st.floor.top(clamp(f.x, st.view.l, st.view.r))) {
          this.shatter(f.x, f.y + f.len * 0.7, 14);
          this.falls.splice(k, 1);
        }
      }
      for (let k = this.bits.length - 1; k >= 0; k--) {
        const b = this.bits[k];
        b.vy += 700 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.a += b.va * dt;
        if ((b.t -= dt * 1.7) < 0) this.bits.splice(k, 1);
      }
    }
    shatter(x, y, n) {
      for (let k = 0; k < n; k++) this.bits.push({ x, y, vx: rand(-110, 110), vy: rand(-170, -20), a: rand(TAU), va: rand(-12, 12), s: rand(1.4, 3.6), t: 1 });
    }
    hit(x, y) {
      const { st } = this;
      if (y < st.H - 1) return null;
      for (const i of this.list) if (i.wait <= 0 && i.len > 4 && Math.abs(x - i.x) < i.w + 3 && y < st.arcBottom(i.x) + i.len + 3 && y > st.arcBottom(i.x) - 1) return { cursor: 'pointer', i };
      return null;
    }
    click(d) {
      this.snap(d.i);
      return true;
    }
    release(d) {
      if (d.far < 60) this.click(d);
    }
    typed(x) {
      const near = this.list.find((i) => i.wait <= 0 && Math.abs(i.x - x) < 24);
      if (near) near.sh = pick([-0.22, 0.22]);
    }
    spike(c, len, w, tw) {
      const { st } = this;
      c.beginPath();
      c.moveTo(-w, -1);
      c.bezierCurveTo(-w * 0.92, len * 0.3, -w * (0.28 + 0.12 * Math.sin(tw)), len * 0.62, 0, len);
      c.bezierCurveTo(w * (0.34 + 0.12 * Math.cos(tw)), len * 0.6, w * 0.84, len * 0.34, w, -1);
      c.closePath();
      const g = c.createLinearGradient(0, 0, 0, len);
      if (st.outDark) {
        g.addColorStop(0, 'rgba(228,238,248,.30)');
        g.addColorStop(1, 'rgba(236,244,252,.78)');
      } else {
        g.addColorStop(0, 'rgba(196,214,230,.55)');
        g.addColorStop(0.7, 'rgba(158,186,210,.62)');
        g.addColorStop(1, 'rgba(120,154,184,.70)');
      }
      c.fillStyle = g;
      c.fill();
      c.strokeStyle = 'rgba(255,255,255,.75)';
      c.lineWidth = Math.max(0.7, w * 0.2);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-w * 0.36, len * 0.08);
      c.quadraticCurveTo(-w * 0.28, len * 0.4, -w * 0.08, len * 0.66);
      c.stroke();
    }
    back(c) {
      const { st } = this;
      for (const i of this.list) {
        if (i.wait > 0 || i.len < 1.5) continue;
        c.save();
        c.translate(i.x, st.arcBottom(i.x));
        c.rotate(i.sh * Math.sin(st.time * 26));
        this.spike(c, i.len, i.w * clamp(i.len / 8, 0.5, 1), i.tw);
        c.restore();
      }
    }
    front(c) {
      for (const f of this.falls) {
        c.save();
        c.translate(f.x, f.y);
        c.rotate(f.a);
        this.spike(c, f.len, f.w, f.tw);
        c.restore();
      }
      c.fillStyle = this.st.outDark ? 'rgba(232,242,250,.8)' : 'rgba(146,176,202,.75)';
      for (const b of this.bits) {
        c.save();
        c.globalAlpha = clamp(b.t * 1.6, 0, 1);
        c.translate(b.x, b.y);
        c.rotate(b.a);
        c.beginPath();
        c.moveTo(0, -b.s);
        c.lineTo(b.s * 0.6, b.s * 0.7);
        c.lineTo(-b.s * 0.7, b.s * 0.5);
        c.closePath();
        c.fill();
        c.restore();
      }
    }
  }

  N.Icicles = Icicles;
})();

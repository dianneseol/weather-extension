/* 날씨 검색창 엔진 — 구름(누르면 비나 눈을 짜냄, 치우면 해가 나옴) */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N || N.Clouds) return;
  const { TAU, clamp, lerp, rand, ease, hash, sprite } = N.u;

  /* ── 구름 ────────────────────────────────────── */
  const TONES = {
    light: ['#ffffff', '#edf1f5', 'rgba(70,90,116,.26)'],
    night: ['#fbfbfe', '#dfe2ee', 'rgba(70,76,116,.28)'],
    dark: ['#dfe3e8', '#a9b1bb', 'rgba(0,0,0,.34)'],
    storm: ['#8d939d', '#666d79', 'rgba(40,44,56,.32)'],
  };
  /** 외곽선 없이 부드러운 그림자와 한 번의 명암만 준 구름 */
  const cloudSprite = (shape, tone) =>
    sprite(
      `cloud-${shape}-${tone}`,
      200,
      130,
      (c) => {
        const [top, low, halo] = TONES[tone];
        const j = (k) => hash(shape * 17 + k) - 0.5;
        c.translate(15, 12);
        c.beginPath();
        for (const [x, y, r] of [
          [48, 59, 20 + j(1) * 3],
          [78 + j(2) * 10, 44 + j(3) * 6, 29 + j(4) * 5],
          [116 + j(5) * 8, 53 + j(6) * 5, 22 + j(7) * 6],
          [136, 64, 16],
        ]) {
          c.moveTo(x + r, y);
          c.arc(x, y, r, 0, TAU);
        }
        c.roundRect(30, 54, 121, 27, 13.5);
        const g = c.createLinearGradient(0, 16, 0, 82);
        g.addColorStop(0, top);
        g.addColorStop(0.5, top);
        g.addColorStop(1, low);
        c.fillStyle = g;
        c.shadowColor = halo;
        c.shadowBlur = 26;
        c.shadowOffsetY = 10;
        c.fill();
      },
      2
    );

  class Clouds {
    name = 'clouds';
    constructor(st, wx) {
      this.st = st;
      this.wx = wx;
      this.storm = wx.kind === 'storm';
      this.heavy = wx.kind === 'overcast';
      this.cold = (wx.temp ?? 10) <= 0;
      this.night = !!wx.night;
      this.bright = 0;
      this.drops = [];
      this.list = [];
      this.phase = N.moonPhase();
      this.layout();
    }
    layout() {
      const { st } = this;
      const { W, room, view: v } = st;
      const k = this.lastW ? W / this.lastW : 1;
      this.lastW = W;
      this.roomy = !st.busy;
      const size = this.roomy ? clamp((v.r - v.l) / 960, 0.95, 1.75) : 0.72;
      this.r = this.roomy ? clamp((v.r - v.l) * 0.021, 22, 36) : clamp(room * 0.13, 10, 18);
      const p = clamp(this.wx.prog ?? 0.7, 0.08, 0.92);
      // 글을 읽는 페이지에서는 검색창 오른쪽 빈자리에 모아 띄운다
      this.x0 = !this.roomy && v.r - W > 180 ? W + 10 : v.l;
      this.body = this.roomy
        ? { x: lerp(v.l + 90, v.r - 90, p), y: v.t + lerp(150, 92, Math.sin(Math.PI * p)) }
        : { x: W + Math.min(56, (v.r - W) / 2), y: st.H * 0.42 };
      if (!this.list.length) {
        const n = this.storm ? (this.roomy ? 3 : 1) : this.roomy ? (this.heavy ? 7 : 5) : this.heavy ? 3 : 2;
        for (let i = 0; i < n; i++) {
          const s = size * rand(0.82, 1.12);
          this.list.push({
            shape: (Math.random() * 6) | 0,
            s,
            // 하나는 해를 가리도록 놓는다
            x: this.storm && !this.roomy ? this.body.x + 14 : this.storm ? W * 0.5 + (i ? (i === 1 ? -1 : 1) * W * rand(0.62, 0.8) : 0) : i === 0 ? this.body.x : lerp(this.x0 + 40, this.roomy ? v.r - 40 : Math.max(this.x0 + 40, st.nook - 50), (i - 0.4 + rand(0.3)) / Math.max(1, n - 1)),
            lane: rand(0.35, 1),
            vx: rand(2, 6) * (Math.random() < 0.5 ? -1 : 1) + clamp(this.wx.windX || 0, -1, 1) * 16,
            fx: 0,
            y: 0,
            vy: 0,
            wet: 0,
            sq: 0,
            vs: 0,
            ph: rand(9),
          });
        }
        this.size = size;
        for (const c of this.list) c.y = this.lane(c);
      } else
        for (const c of this.list) {
          c.x *= k;
          c.s = size * clamp(c.s / (this.size || size), 0.8, 1.15);
        }
      this.size = size;
    }
    /** 떠 있는 높이: 위쪽 메뉴와 로고 사이의 빈 하늘 */
    lane(c) {
      const { view: v, H } = this.st;
      if (!this.roomy) return lerp(Math.max(v.t + 20, -14), H, c.lane);
      const half = 30 * (this.size || 1);
      const lo = 44 + half;
      const hi = Math.max(lo, -v.t - this.st.crown - half); // 로고 위에서 멈춘다
      return v.t + lerp(lo, this.storm ? Math.min(hi, lo + 40) : hi, c.lane);
    }
    shift(dx, dy) {
      N.slide(this.drops, dx, dy);
      if (this.roomy) {
        N.slide(this.list, dx, dy);
        N.slide([this.body], dx, dy);
      }
    }
    box(c) {
      return { w: 60 * c.s, h: 30 * c.s };
    }
    step(dt) {
      const { st } = this;
      const p = st.ptr;
      let cover = 0;
      for (const c of this.list) {
        const b = this.box(c);
        if (c.held) {
          const k = ease(dt, 15);
          const x0 = c.x;
          c.x += (p.x + c.gx - c.x) * k;
          c.y += (clamp(p.y + c.gy, st.view.t + 8, st.low - 60) - c.y) * k;
          c.fx = lerp(c.fx, (c.x - x0) / dt, 0.3);
          const pressed = st.time - c.since > 0.16;
          c.wet = Math.min(1, c.wet + (pressed ? dt * 2.4 : 0));
          if (pressed && !this.storm) this.squeeze(c, dt, b);
        } else {
          c.wet = Math.max(0, c.wet - dt * 0.8);
          c.fx *= Math.exp(-dt * 0.9);
          c.x += (c.vx + c.fx) * dt;
          c.y += (this.lane(c) - c.y) * ease(dt, 1.3);
          if (!this.roomy) {
            const lo = Math.min(this.x0 + b.w, (this.x0 + st.nook) / 2);
            const hi = Math.max(lo, st.nook - b.w - 4);
            if (c.x < lo) [c.x, c.vx, c.fx] = [c.x + (lo - c.x) * ease(dt, 5), Math.abs(c.vx), 0];
            if (c.x > hi) [c.x, c.vx, c.fx] = [c.x + (hi - c.x) * ease(dt, 5), -Math.abs(c.vx), 0];
          } else {
            const over = b.w + 16;
            if (c.x > st.view.r + over) c.x = this.x0 - over + 2;
            if (c.x < this.x0 - over) c.x = st.view.r + over - 2;
          }
        }
        const goal = c.held ? 0.2 : 0;
        c.vs += ((goal - c.sq) * 210 - c.vs * 11) * dt;
        c.sq += c.vs * dt;
        const d = Math.hypot((c.x - this.body.x) / (b.w + this.r * 0.5), (c.y - this.body.y) / (b.h + this.r * 0.9));
        cover = Math.max(cover, clamp(1.35 - d, 0, 0.72));
        cover = Math.min(1, cover + clamp(1 - d, 0, 1) * 0.35);
      }
      const goal = 1 - cover;
      this.bright += (goal - this.bright) * ease(dt, 2.6);
      for (let i = this.drops.length - 1; i >= 0; i--) {
        const d = this.drops[i];
        const y0 = d.y;
        if (d.snow) {
          d.p += dt * 2;
          d.x += (Math.sin(d.p) * 12 + d.vx) * dt;
          d.y += d.v * dt;
        } else {
          d.v = Math.min(780, d.v + 1000 * dt);
          d.x += d.vx * dt;
          d.y += d.v * dt;
        }
        const hit = st.cross(d.x, y0, d.y);
        if (hit) {
          if (!d.snow) st.water.hit(d.x, 5, hit.g);
          this.drops.splice(i, 1);
          continue;
        }
        if (d.y > st.view.b + 6) this.drops.splice(i, 1);
      }
    }
    squeeze(c, dt, b) {
      const rate = (this.cold ? 34 : 58) * c.s * dt * (this.st.calm ? 0.5 : 1);
      for (let n = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0); n > 0 && this.drops.length < 260; n--)
        this.drops.push({
          x: c.x + rand(-b.w * 0.74, b.w * 0.74),
          y: c.y + b.h * 0.62,
          vx: c.fx * 0.18,
          v: this.cold ? rand(50, 90) : 130,
          snow: this.cold,
          p: rand(6),
          r: rand(1.1, 2.4),
        });
    }
    hit(x, y) {
      if (y > 6 && y < this.st.H && x > 0 && x < this.st.W) return null; // 검색창 글자 위에서는 잡지 않는다
      for (let i = this.list.length - 1; i >= 0; i--) {
        const c = this.list[i];
        const b = this.box(c);
        if (((x - c.x) / b.w) ** 2 + ((y - c.y) / b.h) ** 2 < 1) return { cursor: 'grab', c };
      }
      return null;
    }
    grab(d, p) {
      const c = d.c;
      c.held = true;
      c.since = this.st.time;
      c.gx = c.x - p.x;
      c.gy = c.y - p.y;
      c.fx = 0;
      if (this.storm) this.st.layers.find((l) => l.name === 'rain')?.strike(c.x, c.y + this.box(c).h * 0.5);
      this.list.splice(this.list.indexOf(c), 1);
      this.list.push(c);
    }
    release(d) {
      d.c.held = false;
      d.c.fx = clamp(this.st.ptr.vx * 0.85, -900, 900);
    }
    typed(x) {
      for (const c of this.list) if (Math.abs(c.x - x) < this.box(c).w * 1.2) c.vs += 1.1;
    }
    tap(x) {
      this.typed(x);
    }

    back(c) {
      if (this.storm) return;
      const { st, body, r } = this;
      const a = lerp(this.heavy ? 0.12 : 0.4, 1, this.bright);
      if (this.night) N.drawMoon(c, body.x, body.y, r * 0.9, this.phase, a, st.outDark, this.roomy);
      else N.drawSun(c, body.x, body.y, r, st.time, a, st.outDark, this.roomy);
    }
    mid(c) {
      const { st } = this;
      c.save(); // 검색창 위에 드리우는 그림자
      c.beginPath();
      st.trace(c);
      c.clip();
      for (const k of this.list) {
        const b = this.box(k);
        const near = clamp(1 - Math.abs(k.y) / 170, 0, 1) * (0.05 + 0.07 * k.wet) * (st.boxDark ? 1.8 : 1);
        if (near < 0.01) continue;
        const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, `rgba(52,74,108,${near})`);
        g.addColorStop(1, 'rgba(52,74,108,0)');
        c.save();
        c.translate(k.x, 3);
        c.scale(b.w * 1.05, st.H * 0.62);
        c.fillStyle = g;
        c.fillRect(-1, -1, 2, 2);
        c.restore();
      }
      c.restore();

      const ink = st.outDark ? 'rgba(214,226,238,.5)' : 'rgba(84,112,140,.46)';
      c.strokeStyle = ink;
      c.lineCap = 'round';
      c.lineWidth = 1.05;
      c.beginPath();
      for (const d of this.drops) {
        if (d.snow) continue;
        c.moveTo(d.x, d.y);
        c.lineTo(d.x - d.vx * 0.02, d.y - 5 - d.v * 0.016);
      }
      c.stroke();
      c.fillStyle = st.outDark ? '#ffffff' : '#bccbda';
      c.beginPath();
      for (const d of this.drops) {
        if (!d.snow) continue;
        c.moveTo(d.x + d.r, d.y);
        c.arc(d.x, d.y, d.r, 0, TAU);
      }
      c.fill();
    }
    front(c) {
      const { st } = this;
      const tone = st.outDark ? 'dark' : this.night ? 'night' : 'light';
      for (const k of this.list) {
        const bob = Math.sin(st.time * 0.8 + k.ph) * 1.6;
        const sx = k.s * (1 + k.sq * 0.42);
        const sy = k.s * (1 - k.sq * 0.62);
        c.save();
        c.translate(k.x, k.y + bob);
        c.scale(sx, sy);
        const dim = this.storm ? 1 : clamp((this.heavy ? 0.26 : 0) + k.wet * 0.66, 0, 1);
        if (dim < 1) c.drawImage(cloudSprite(k.shape, tone), -100, -62, 200, 130);
        if (dim > 0) {
          c.globalAlpha = dim;
          c.drawImage(cloudSprite(k.shape, 'storm'), -100, -62, 200, 130);
        }
        c.restore();
      }
    }
  }

  N.Clouds = Clouds;
})();

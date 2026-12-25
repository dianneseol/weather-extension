/* 날씨 검색창 엔진 — 나뭇잎: 강풍에 휩쓸려 구석에 모이고, 맑은 가을날에는 바닥에 누워 있습니다 */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N || N.Leaves) return;
  const { TAU, clamp, lerp, rand, pick, ease, noise } = N.u;

  const LOOK = {
    spring: ['#f0b9c0', '#eca9a4', '#f3d3d3'],
    summer: ['#8fae88', '#a9bf86', '#7d9f78'],
    autumn: ['#cf7f4a', '#dba148', '#b9604c', '#e0bd6e'],
    winter: ['#b39a7e', '#9d846a', '#c7b196'],
  };

  class Leaves {
    name = 'leaves';
    /** rest면 바람이 그친 뒤 남은 잎이다. 새로 날아오지 않고 바닥으로 내려앉는다 */
    constructor(st, wx, saved, { rest = false, wet = false } = {}) {
      this.st = st;
      this.rest = rest;
      this.wet = wet;
      this.windy = !rest && (wx.wind ?? 0) >= 7;
      this.dir = (wx.windX || 1) < 0 ? -1 : 1;
      this.power = this.windy ? clamp((wx.wind ?? 9) / 14, 0.45, 1.3) : 0;
      this.look = LOOK[wx.season || 'autumn'];
      this.petal = wx.season === 'spring';
      this.gusts = [];
      this.nextGust = 0.3;
      this.leaves = [];
      const k = st.calm ? 0.4 : st.busy ? 0.5 : 1;
      this.most = Math.round((this.windy ? 74 : 40) * k);
      const n = rest ? 0 : Math.round((this.windy ? 24 : 34) * k);
      for (let i = 0; i < n; i++) {
        const l = this.leaf({}, true);
        // 가을날에는 대부분 이미 떨어져 있다
        if (!this.windy && i > 2) this.lay(l, i % 7 === 0 ? st.bar : st.floor);
        this.leaves.push(l);
      }
      for (const s of (saved?.list || []).slice(0, 70)) {
        const l = this.leaf({}, true);
        Object.assign(l, { x: lerp(st.view.l, st.view.r, s.x), s: s.s, c: s.c, t: 9 });
        if (s.on === 'bar') l.x = clamp(s.x * st.W, 6, st.W - 6);
        if (s.y !== undefined && st.live) {
          // 허공에 날리던 잎은 그 자리에서부터 내려온다
          l.y = lerp(st.view.t, st.view.b, s.y);
          l.vx *= 0.25;
        } else this.lay(l, s.on === 'bar' ? st.bar : st.floor, l.x);
        this.leaves.push(l);
      }
      if (this.windy) this.leaves.length = Math.min(this.leaves.length, this.most);
    }
    lay(l, g, x) {
      const pad = g === this.st.bar ? g.a * 0.6 + 4 : 8;
      l.x = x ?? rand(g.x0 + pad, g.x1 - pad);
      l.on = g;
      l.up = 0;
      l.y = g.top(l.x) - 2.8 * l.s;
      l.vx = l.vy = 0;
    }
    leaf(l, first) {
      const v = this.st.view;
      l.x = first || !this.windy ? rand(v.l, v.r) : this.dir > 0 ? v.l - rand(8, 80) : v.r + rand(8, 80);
      l.y = first ? rand(v.t, this.st.low - 60) : this.windy ? rand(v.t, this.st.low - 40) : v.t - 20;
      l.vx = this.dir * rand(130, 280) * this.power;
      l.vy = rand(-12, 26);
      l.a = rand(TAU);
      l.va = rand(-6, 6);
      l.s = rand(0.95, 1.6) * (this.st.busy ? 0.75 : 1);
      l.c = pick(this.look);
      l.p = rand(TAU);
      l.f = rand(1.6, 3.2);
      l.on = null;
      l.t = 0;
      return l;
    }
    shift(dx, dy) {
      N.slide(this.leaves.filter((l) => l.on !== this.st.bar), dx, dy);
      for (const g of this.gusts) g.y += dy;
    }
    sweep(s) {
      const v = Math.hypot(s.vx, s.vy);
      if (v < 40) return;
      for (const l of this.leaves) {
        if (l.held) continue;
        const d = N.gap(s, l.x, l.y);
        const R = l.on ? 26 : 74;
        if (d > R) continue;
        const k = 1 - d / R;
        if (l.on) {
          // 바닥의 잎은 쓸려 떠오른다
          l.on = null;
          l.y -= 3;
          l.vx = clamp(s.vx, -1100, 1100) * rand(0.25, 0.75);
          l.vy = -rand(40, 130) - Math.min(260, Math.abs(s.vx) * 0.16);
          l.va = rand(-9, 9);
          l.t = 0;
        } else {
          l.vx += clamp(s.vx, -1000, 1000) * Math.min(1, s.dt * 10) * k;
          l.vy += clamp(s.vy, -1000, 1000) * Math.min(1, s.dt * 10) * k;
        }
      }
    }
    step(dt) {
      const { st, dir, power } = this;
      const { view: v, ptr: p, W, H } = st;
      const blow = power * (1 + 0.55 * Math.sin(st.time * 0.9) + 0.3 * Math.sin(st.time * 2.3));
      const list = this.leaves;
      if (!this.rest && (this.windy ? list.length < this.most && Math.random() < dt * 1.5 : list.filter((l) => !l.on).length < 2 && Math.random() < dt * 0.25)) {
        if (list.length >= this.most) list.splice(list.findIndex((l) => l.on), 1);
        list.push(this.leaf({}));
      }
      for (let i = list.length - 1; i >= 0; i--) {
        const l = list[i];
        l.t += dt;
        if (l.held) {
          l.x += (p.x - l.x) * ease(dt, 20);
          l.y += (p.y - l.y) * ease(dt, 20);
          l.vx = p.vx;
          l.vy = p.vy;
          l.a += p.vx * dt * 0.01;
          continue;
        }
        if (l.on) {
          const g = l.on;
          // 돌풍이 불면 미끄러지다 튀어 오른다. 구석에 몰린 잎은 서로 기대어 버틴다
          if (blow > 0.75) {
            const corner = g === st.floor && (dir > 0 ? v.r - l.x : l.x - v.l) < 130;
            l.vx += (dir * (corner ? 6 : 70) * (blow - 0.6) * (0.5 + noise(l.p + st.time)) - l.vx) * ease(dt, 2);
            if (Math.random() < dt * (corner ? 0.02 : 0.4) * blow) {
              l.on = null;
              l.vy = -rand(60, 190) * power;
              l.vx = dir * rand(120, 300) * power;
              l.t = 0;
              continue;
            }
          } else l.vx *= Math.exp(-dt * 5);
          l.x += l.vx * dt;
          l.a += l.vx * dt * 0.02;
          if (g === st.floor) l.x = clamp(l.x, v.l + 7, v.r - 7);
          else if (!g.has(l.x)) {
            l.on = null;
            continue;
          }
          let up = 0;
          for (let k = 0; k < i; k++) if (list[k].on === g && Math.abs(list[k].x - l.x) < 11) up += 2.4; // 겹치면 포개진다
          if (g === st.floor && up > 7) {
            // 높이 쌓이면 벽 반대쪽으로 미끄러져 비스듬한 더미가 된다
            const away = l.x > (v.l + v.r) / 2 ? -1 : 1;
            l.x += away * (up - 5) * (1.4 + l.f) * dt;
          }
          l.up = (l.up || 0) + (Math.min(up, 24) - (l.up || 0)) * ease(dt, 8);
          const y = g.top(clamp(l.x, g.x0, g.x1)) - 2.8 * l.s - l.up;
          // 잎이 누운 뒤에 내린 눈은 잎을 덮는다. 밑이 꺼지면 함께 내려앉는다
          l.y = st.snow ? Math.max(l.y, y) : y;
          if (this.wet && g === st.bar && Math.random() < dt * 0.45) {
            // 빗물에 씻겨 검색창에서 흘러내린다
            const s = l.x < W / 2 ? -1 : 1;
            Object.assign(l, { on: null, t: -0.5, x: s < 0 ? -5 : W + 5, y: 4, vx: s * rand(20, 50), vy: 40 });
          }
          continue;
        }
        const y0 = l.y;
        const sway = Math.sin(st.time * l.f + l.p);
        l.vx += ((this.windy ? dir * 210 * blow : sway * 46) - l.vx) * ease(dt, 0.9);
        l.vy += ((this.windy ? sway * 40 + 16 : (this.wet ? 210 : 46) + 26 * Math.cos(st.time * l.f * 2 + l.p)) - l.vy) * ease(dt, 1.7);
        l.x += l.vx * dt;
        l.y += l.vy * dt;
        l.a += (l.va * 0.6 + l.vx * 0.012) * dt;
        const hit = l.vy > 0 && l.t > 0.12 ? st.cross(l.x, y0, l.y + 2) : null;
        if (hit) {
          const calm = Math.abs(l.vx) < 260;
          if (this.rest || (calm && Math.random() < (hit.g === st.floor ? 0.9 : 0.6))) {
            l.on = hit.g;
            l.y = hit.y - 2.8 * l.s;
            l.up = 0;
            l.vx *= 0.4;
          } else {
            l.y = hit.y - 3;
            l.vy = -Math.abs(l.vy) * 0.5 - 20;
          }
        } else if (l.x > 0 && l.x < W && l.y > 2 && l.y < H) l.y = y0 < H / 2 ? -2 : H + 3;
        const end = dir > 0 ? l.x > v.r - 6 : l.x < v.l + 6;
        if (this.windy && end) {
          if (l.y > st.low - 260 && list.length < this.most * 1.2) {
            // 바람이 막히는 구석에 떨어져 모인다
            l.x = dir > 0 ? v.r - 7 : v.l + 7;
            l.vx *= -0.12;
            l.vy = Math.max(l.vy, 60);
          } else this.leaf(l);
        } else if (this.rest) l.x = clamp(l.x, v.l + 7, v.r - 7);
        else if (l.x > v.r + 90 || l.x < v.l - 90 || l.y > v.b + 20 || l.y < v.t - 120) this.leaf(l);
      }
      if (!this.windy) return;
      if ((this.nextGust -= dt) < 0 && !st.calm) {
        this.nextGust = rand(0.5, 1.3) / power;
        this.gusts.push({ y: rand(v.t + 20, st.low - 60), t: 0, len: rand(240, 520), amp: rand(6, 20), at: rand(0.02, 0.7) });
      }
      for (let i = this.gusts.length - 1; i >= 0; i--) if ((this.gusts[i].t += dt * 0.72) > 1) this.gusts.splice(i, 1);
    }
    hit(x, y) {
      for (const l of this.leaves) if ((l.x - x) ** 2 + (l.y - y) ** 2 < 90) return { cursor: 'grab', l };
      return null;
    }
    grab(d) {
      d.l.held = true;
      d.l.on = null;
    }
    release(d) {
      d.l.held = false;
      d.l.t = 0;
      d.l.vx = clamp(d.l.vx, -700, 700);
      d.l.vy = clamp(d.l.vy, -700, 700);
    }
    typed(x) {
      for (const l of this.leaves)
        if (l.on === this.st.bar && Math.abs(l.x - x) < 40) {
          l.on = null;
          l.vy = -rand(60, 120);
          l.t = 0;
        }
    }
    save() {
      const v = this.st.view;
      const n = (k) => +k.toFixed(3);
      return {
        list: this.leaves
          .filter((l) => l.on || (l.x > v.l && l.x < v.r && l.y > v.t && l.y < v.b))
          .sort((a, b) => !!b.on - !!a.on)
          .slice(0, 70)
          .map((l) => ({ x: n(l.on === this.st.bar ? l.x / this.st.W : (l.x - v.l) / (v.r - v.l)), on: l.on?.id, y: l.on ? undefined : n((l.y - v.t) / (v.b - v.t)), s: n(l.s), c: l.c })),
      };
    }

    /** 옅게 스쳐 가는 바람 줄기 */
    back(c) {
      const { st } = this;
      const v = st.view;
      const span = v.r - v.l;
      c.lineCap = 'round';
      c.lineWidth = 1.2;
      const ink = st.outDark ? '226,232,240' : '110,126,144';
      for (const g of this.gusts) {
        const x0 = this.dir > 0 ? v.l + g.at * span : v.r - g.at * span;
        const head = x0 + this.dir * g.len * lerp(-0.2, 1.5, g.t);
        const tail = head - this.dir * g.len;
        const k = c.createLinearGradient(tail, 0, head, 0);
        k.addColorStop(0, `rgba(${ink},0)`);
        k.addColorStop(0.7, `rgba(${ink},${0.4 * Math.sin(g.t * Math.PI)})`);
        k.addColorStop(1, `rgba(${ink},0)`);
        c.strokeStyle = k;
        c.beginPath();
        c.moveTo(tail, g.y);
        c.bezierCurveTo(lerp(tail, head, 0.33), g.y - g.amp, lerp(tail, head, 0.66), g.y + g.amp, head, g.y);
        c.stroke();
      }
    }
    /** 바닥에 깔린 잎은 눈과 물보다 먼저 그려, 그 아래에 묻히고 잠긴다 */
    mid(c) {
      if (this.rest) this.paint(c, (l) => l.on);
    }
    front(c) {
      this.paint(c, (l) => !this.rest || !l.on);
    }
    paint(c, pick) {
      const { st } = this;
      for (const l of this.leaves) {
        if (!pick(l)) continue;
        const tilt = l.on ? 0.34 + 0.22 * noise(l.p) : 0.4 + 0.6 * Math.abs(Math.sin(st.time * l.f * 1.4 + l.p));
        c.save();
        c.translate(l.x, l.y);
        c.rotate(l.on ? Math.sin(l.a) * 0.5 : l.a);
        if (l.on) c.scale(1, tilt);
        if (l.on) c.rotate(l.p);
        c.scale(l.s, l.on ? l.s : l.s * tilt);
        c.fillStyle = l.c;
        c.beginPath();
        if (this.petal) {
          c.moveTo(0, 5);
          c.bezierCurveTo(-5.4, 1.4, -4, -5.2, 0, -4.2);
          c.bezierCurveTo(4, -5.2, 5.4, 1.4, 0, 5);
          c.fill();
        } else {
          c.moveTo(0, -7);
          c.bezierCurveTo(5, -3.4, 4.6, 3, 0, 6.4);
          c.bezierCurveTo(-4.6, 3, -5, -3.4, 0, -7);
          c.fill();
          c.fillStyle = 'rgba(0,0,0,.10)'; // 잎맥 대신 한쪽만 살짝 어둡게
          c.beginPath();
          c.moveTo(0, -7);
          c.bezierCurveTo(5, -3.4, 4.6, 3, 0, 6.4);
          c.closePath();
          c.fill();
          c.strokeStyle = l.c;
          c.lineWidth = 0.9;
          c.beginPath();
          c.moveTo(0, 5);
          c.lineTo(0, 9);
          c.stroke();
        }
        c.restore();
      }
    }
  }

  N.Leaves = Leaves;
})();

/* 날씨 검색창 엔진 — 눈
 *
 * 눈은 마우스를 눌러야만 움직입니다. 스치기만 해서는 아무 일도 없습니다.
 *   누르면        손 아래의 눈이 모여 뭉칩니다.
 *   누른 채 끌면  바닥에 붙어 구르며 커지고, 위로 올리면 들립니다.
 *   놓으면        그 자리에 남거나, 떨어지거나, 다른 눈덩이 위에 얹힙니다.
 *
 * 눈덩이는 원이 아니라 방향마다 반지름이 다른 덩어리입니다. 바닥에 닿은 쪽에만 눈이 묻고,
 * 멈춰 있으면 지난 시간만큼 주저앉고, 덮이고, 바닥에 얼어붙습니다.
 *
 * 눈사람은 쌓은 순서대로 자랍니다. 얹은 눈덩이는 하나도 합쳐지지 않고 제 크기 그대로 남고, 몇 단이든 쌓입니다.
 *   몸 + 머리(man)              눈사람
 *   그 위에 하나 더(kid)        머리에 아이 눈덩이가 앉습니다. 아래의 몸과 얼굴은 그대로입니다.
 *   그 위에 또 하나             아이의 얼굴이 새 덩이로 올라가고, 밑의 덩이는 아이의 몸(limb)이 됩니다.
 *   그 위로 계속                같은 차례로 아이의 아이가 앉고 자랍니다.
 *
 * 마른 눈은 잘 부서집니다. 부딪힌 빠르기가 limit()을 넘으면 작고 무른 쪽(tough()가 낮은 쪽)이 부서집니다.
 * 비를 맞거나 진눈깨비로 뭉친 눈은 물을 먹어 더 버팁니다. 우산과 창 벽은 부서지지 않습니다.
 *
 * 눈이 그치고 다른 날씨가 되면(rest) 새 눈은 내리지 않지만, 쌓인 눈과 눈사람은 그대로 남습니다.
 */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N || N.Snow) return;
  const { TAU, clamp, lerp, rand, pick, ease, noise, sprite, smooth } = N.u;
  const { DX } = N.Drift;

  const GR = 1500;
  const SEG = 40; // 눈덩이 둘레를 나눈 수
  const STEP = TAU / SEG;
  const DOWN = Math.PI / 2;
  const WOOL = ['#c4545a', '#5f7fae', '#6d9484', '#e2a33c'];

  /** 눈 색. 흰 바탕에서도 보이도록 옅은 푸른 그늘로 두께를 준다 */
  N.snowTone = (dark) =>
    dark
      ? { top: '#f3f6fa', low: '#a9b7c9', base: '#dde5ee', deep: '#8fa0b6', edge: 'rgba(214,226,240,.55)', dent: 'rgba(86,106,134,.20)', shade: 'rgba(20,30,46,.40)', lit: 'rgba(255,255,255,.55)' }
      : { top: '#ffffff', low: '#dbe5f0', base: '#eff4f9', deep: '#c6d4e4', edge: 'rgba(132,156,186,.62)', dent: 'rgba(122,148,180,.20)', shade: 'rgba(88,112,144,.30)', lit: 'rgba(255,255,255,.95)' };

  const flakeSprite = (dark) =>
    sprite(dark ? 'flake-d' : 'flake-l', 16, 16, (c) => {
      const g = c.createRadialGradient(7, 6.6, 0.6, 8, 8, 7.4);
      if (dark) {
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.5, 'rgba(240,245,251,.85)');
        g.addColorStop(1, 'rgba(226,235,246,0)');
      } else {
        g.addColorStop(0, 'rgba(244,248,252,1)');
        g.addColorStop(0.45, 'rgba(196,212,230,.95)');
        g.addColorStop(0.78, 'rgba(164,186,210,.70)');
        g.addColorStop(1, 'rgba(164,186,210,0)');
      }
      c.fillStyle = g;
      c.fillRect(0, 0, 16, 16);
    }, 3);

  const wrap = (a) => {
    a %= TAU;
    return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a;
  };

  class Snow {
    name = 'snow';
    constructor(st, wx, saved) {
      this.st = st;
      st.snow = this;
      this.level = clamp(wx.level ?? 0.5, 0.1, 1);
      this.temp = wx.temp ?? -2;
      this.slush = !!wx.slush;
      this.rest = !!wx.rest; // 눈은 그쳤고 남은 것만 있다
      this.wind = clamp(wx.windX || 0, -1, 1);
      this.lean = this.wind * 0.3;
      this.slant = this.lean;
      this.flakes = [];
      this.puffs = [];
      this.clods = [];
      this.balls = [];
      this.splats = []; // 창 벽에 맞아 붙은 눈
      this.look = { x: 0, y: 0 };
      this.drifts = new Map();
      for (const g of st.grounds)
        this.drifts.set(
          g,
          new N.Drift(st, g, {
            cap: (x, e) => this.cap(g, x, e),
            inset: 0.2,
            steep: 1.7,
            flow: 0.05,
            soft: this.slush ? 0.7 : 3.2, // 비에 팬 자국은 오래 남는다
            keep: 0.7,
            pile: 0.66,
            spill: (x, y, dir, v) => v > 6 && this.clod(x + dir * 2, y, dir * 14, 10, v),
          })
        );
      this.layout();
      const start = this.rest ? 0 : st.live ? 0.22 : this.slush ? 0.7 : 0.8;
      for (const [g, D] of this.drifts) {
        D.fill(start);
        const old = saved?.bank?.[g.id];
        if (!old) continue;
        // 전에 쌓인 눈을 되살리고, 자리를 비운 동안 내린 만큼 더한다
        D.unpack(old).forEach((v, i) => (D.d[i] = this.rest || st.live ? v : Math.max(v, Math.min(D.cap[i] * start, v + (st.away || 0) * 0.35))));
      }
      this.thaw = this.slush || this.rest ? new N.Thaw(st, this, saved?.thaw, this.rest ? { wet: wx.wet, temp: this.temp } : null) : null;
      this.restore(saved);
    }
    leave() {
      this.thaw?.leave();
      for (const g of this.st.grounds) g.depth = null;
      if (this.st.snow === this) this.st.snow = null;
    }
    /** 바닥에 남은 눈의 평균 두께 */
    meanDeep() {
      const { d, n } = this.drift(this.st.floor);
      let sum = 0;
      for (let i = 0; i < n; i += 4) sum += d[i];
      return (sum * 4) / n;
    }
    /** 그 자리에 쌓일 수 있는 눈의 두께 */
    cap(g, x, e) {
      const { st } = this;
      const k = this.slush ? 0.62 : 1;
      if (g === st.bar) {
        const most = st.still ? 6 : clamp(st.room * 0.07, 8, 15);
        const t = clamp(e / (most * 1.7 + 4), 0, 1);
        return most * k * Math.sqrt(1 - (1 - t) ** 2) * (0.84 + 0.34 * noise(x * 0.017 + 3.1));
      }
      const most = st.busy ? 15 : clamp((st.view.b - st.view.t) * 0.034, 20, 34);
      return Math.min(st.clear(x + g.x0), k * (most * (0.72 + 0.56 * noise(x * 0.0042 + 1.7) + 0.1 * noise(x * 0.03)) + (st.busy ? 8 : 26) * Math.exp(-e / 80))); // 구석에 더 쌓인다
    }
    layout() {
      const { st } = this;
      const v = st.view;
      for (const D of this.drifts.values()) D.layout();
      const area = ((v.r - v.l) * (v.b - v.t)) / 1e6;
      this.want = this.rest ? 0 : Math.round(clamp(area, 0.02, 3) * lerp(26, 118, this.level) * (st.busy ? (st.still ? 1.25 : 0.6) : 1) * (st.calm ? 0.35 : 1));
    }
    /** 우산 지붕. 펴져 있을 때만 */
    get roof() {
      const r = this.st.umb?.roof;
      return r?.on ? r : null;
    }
    drift(g) {
      return g?.id === 'roof' ? g : this.drifts.get(g);
    }
    /** 눈덩이가 놓일 수 있는 면. 검색 결과에서는 검색바에 아무것도 올라가지 않는다 */
    lands() {
      const { st, roof } = this;
      const list = st.still ? [st.floor] : [st.bar, st.floor];
      if (roof) list.push(roof);
      return list;
    }
    rMax(g) {
      const { st } = this;
      return g === st.bar ? clamp(st.room * 0.13, 12, 28) : g?.id === 'roof' ? 34 : st.busy ? 56 : 82;
    }

    /* ── 단단하기 ─────────────────────────────── */
    /** 물을 먹은 정도 0~1. 진눈깨비로 뭉쳤거나 비를 맞았으면 높다 */
    wet(b) {
      return Math.min(1, Math.max(b.glaze || 0, b.damp || 0));
    }
    /** 이보다 빠르게 부딪히면 부서진다. 마른 눈은 손바닥 한 뼘쯤에서 떨어져도 깨진다 */
    limit(b) {
      return lerp(310, 820, this.wet(b)) * (b.soft ? 1.6 : 1); // 사뿐히 내려놓는 중이면 깨지지 않는다
    }
    /** 둘이 부딪혔을 때 누가 버티는지. 클수록, 물을 먹었을수록 세다 */
    tough(b) {
      return b.mean * (1 + 1.5 * this.wet(b));
    }
    /** a와 b가 v로 부딪힘. n은 b에서 a 쪽. 무른 쪽이 부서지고, 훨씬 세게 부딪히면 둘 다 부서진다 */
    clash(a, b, v, nx, ny, ease = 1) {
      const weak = this.tough(a) <= this.tough(b) ? a : b;
      const firm = weak === a ? b : a;
      if (v < this.limit(weak) * ease) return false;
      const s = weak === a ? 1 : -1;
      if (a.soft && a.vy >= 0 && v < this.limit(a)) return false;
      const back = v * (this.tough(weak) / this.tough(firm));
      this.burst(weak, nx * s, ny * s, v);
      if (back > this.limit(firm) * 2 * ease) this.burst(firm, -nx * s, -ny * s, back);
      else {
        firm.sq = 0.06;
        firm.vx *= 0.7;
        firm.vy *= 0.6;
        const face = firm.man || firm.kid;
        if (face) face.joy = -9;
      }
      return true;
    }
    /** 부서진다. n은 부딪힌 면에서 튕겨 나오는 쪽 */
    burst(b, nx, ny, v) {
      if (b.gone) return;
      const crew = this.crew(b);
      b.gone = true;
      b.held = false;
      for (const k of crew) {
        this.loose(k, rand(-40, 40) + b.vx * 0.2);
        k.vy = Math.max(0, b.vy) * (b.air ? 0.8 : 0.1);
      }
      const n = clamp(Math.round(b.mean * 0.32), 3, 16);
      const to = Math.atan2(ny, nx);
      const wet = this.wet(b);
      for (let i = 0; i < n; i++) {
        const a = to + rand(-1.35, 1.35);
        const s = rand(0.08, 0.36) * Math.min(v, 1000) * (1 - wet * 0.4) + 24;
        const t = rand(TAU);
        const q = b.mean * Math.sqrt(rand(0, 0.6));
        this.clod(b.x + Math.cos(t) * q, b.y + Math.sin(t) * q, Math.cos(a) * s + b.vx * 0.12, Math.sin(a) * s - 30, ((b.area * 0.8) / n) * rand(0.5, 1.5), true);
      }
      this.puff(b.x, b.y, clamp(8 + b.mean * 0.55, 8, 46) | 0, 0.8 + Math.min(1.2, v / 900), nx * 40);
    }
    /** 빠르게 움직이는 b가 다른 덩이에 부딪혔는지 본다. ease는 손에 쥐었을 때처럼 더 버티는 정도 */
    strike(b, ease = 1) {
      const R0 = this.root(b);
      for (const o of this.balls) {
        if (o === b || o.gone || o.air || this.root(o) === R0 || this.root(o).held) continue;
        const dx = b.x - o.x;
        const dy = b.y - o.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d > b.far + o.far) continue;
        const t = Math.atan2(dy, dx);
        if (this.rad(o, t) + this.rad(b, t + Math.PI) - d <= 0) continue;
        const v = -((b.vx - (o.on ? 0 : o.vx)) * dx + (b.vy || 0) * dy) / d;
        if (v > 0 && this.clash(b, o, v, dx / d, dy / d, ease) && b.gone) return true;
      }
      return false;
    }
    /** 우산이 크게 흔들리면 지붕 위의 눈덩이가 튕겨 나간다 */
    unseat(u) {
      for (const b of this.balls)
        if (b.g === u.roof && !b.held) {
          b.vx += (u.vx || 0) * 0.4;
          this.drop(b);
          b.vy = -60;
        }
    }
    /** 손에 든 우산을 휘둘러 눈덩이를 친다. 천천히 씌우는 것은 괜찮다 */
    swat(u) {
      const v = Math.hypot(u.vx || 0, u.vy || 0);
      if (u.mode !== 'held' || v < 160 || !u.roof.on) return;
      for (const b of [...this.balls]) {
        if (b.gone || b.held || b.g === u.roof || this.root(b).held || this.root(b).g === u.roof) continue;
        const k = u.touch(b.x, b.y, b.far, (t) => this.rad(b, t));
        if (!k) continue;
        const hard = u.vx * k.nx + u.vy * k.ny;
        if (hard > this.limit(b) * 2.1) {
          this.burst(b, k.nx, k.ny, hard);
          u.knock(k.nx, k.ny, 0.5);
        } else if (!b.on && !b.air && b.g && !this.rider(b)) Object.assign(b, { vx: clamp(u.vx * 0.6, -260, 260), calm: false, stuck: 0, rest: 0 });
      }
    }

    /* ── 눈송이 ───────────────────────────────── */
    flake(f = {}, first) {
      const v = this.st.view;
      const run = this.lean * (v.b - v.t);
      f.x = rand(v.l - Math.max(0, run) - 12, v.r - Math.min(0, run) + 12);
      f.y = first ? rand(v.t, this.st.low) : v.t - rand(24);
      f.far = Math.random() < 0.5;
      const z = rand(0.55, 1);
      f.r = (f.far ? 2.1 : 3.3) * z;
      f.v = (f.far ? 34 : 56) * lerp(0.75, 1.25, z) * (this.slush ? 1.9 : 1);
      f.p = rand(TAU);
      f.w = rand(0.5, 1.4);
      f.s = rand(5, 16);
      f.vx = f.vy = 0;
      if (first && !f.far && f.x > -6 && f.x < this.st.W + 6 && f.y > -8) f.y = v.t - rand(60);
      return f;
    }
    stepFlakes(dt) {
      const { st, flakes } = this;
      if (this.rest) return;
      const u = st.umb;
      const want = Math.round(this.want * (this.thaw ? lerp(0.25, 1.5, this.thaw.cold) : 1));
      while (flakes.length < want) flakes.push(this.flake({}, !this.ready));
      if (flakes.length > want) for (let i = flakes.length - 1, n = 3; i >= 0 && n; i--) if (flakes[i].y < st.view.t + 4 && flakes.length > want) flakes.splice(i, 1), n--;
      this.ready = true;
      const calm = u ? lerp(1, 0.35, clamp(u.open, 0, 1)) : 1;
      this.slant += (this.lean * calm - this.slant) * Math.min(1, dt * 2);
      if (!st.layers.some((l) => l.name === 'rain')) st.slant = this.slant;
      const t = st.time;
      const drag = Math.exp(-dt * 2.2);
      for (const f of flakes) {
        const x0 = f.x;
        const y0 = f.y;
        f.vx *= drag;
        f.vy *= drag;
        f.x += (f.v * this.slant + Math.sin(t * f.w + f.p) * f.s + f.vx) * dt;
        f.y += (f.v + f.vy) * dt;
        if (u && u.on && u.shades(f.x, f.y, this.slant)) {
          const hit = u.catches(x0, y0);
          if (hit) {
            if (!f.far) u.snow(hit, 0.55);
            this.flake(f);
          } else if (!u.shades(x0, f.y, this.slant)) {
            f.x = x0 + Math.sign(x0 - u.x) * 0.6; // 옆에서 흘러드는 눈송이는 우산을 비켜 간다
          } else this.flake(f); // 우산을 막 편 자리에 떠 있던 눈
          continue;
        }
        if (f.y > y0) {
          const hit = st.cross(f.x, y0, f.y, f.far);
          if (hit) {
            this.flake(f);
            continue;
          }
          if (!f.far && this.balls.length) {
            const b = this.balls.find((b) => Math.hypot(f.x - b.x, f.y - b.y) < b.mean * 0.9);
            if (b) {
              this.flake(f);
              continue;
            }
          }
          if (!f.far && f.x > 0 && f.x < st.W && f.y > 8 && f.y < st.H) {
            this.flake(f);
            continue;
          }
        }
        if (f.y > st.view.b + 8 || f.x < st.view.l - 420 || f.x > st.view.r + 420) this.flake(f);
      }
    }

    /* ── 흩날리는 눈가루와 떨어지는 덩어리 ─────── */
    puff(x, y, n, pow = 1, push = 0) {
      for (let i = 0; i < n && this.puffs.length < 320; i++) {
        const a = -Math.PI / 2 + rand(-1.25, 1.25);
        const v = rand(18, 120) * pow;
        this.puffs.push({ x: x + rand(-4, 4), y: y + rand(-2, 2), vx: Math.cos(a) * v + push * rand(0.3, 1), vy: Math.sin(a) * v, r: rand(0.9, 2.5), t: rand(0.6, 1) });
      }
    }
    /** 눈 한 줌. 떨어진 자리에 쌓인다 */
    clod(x, y, vx, vy, vol, off = false) {
      if (this.clods.length > 110 || vol < 2) return;
      this.clods.push({ off, x, y, vx, vy, vol, r: Math.sqrt((vol * 0.7) / Math.PI), a: rand(TAU), va: rand(-7, 7), s: rand(99) });
    }
    stepBits(dt) {
      const { st, puffs, clods } = this;
      const slow = Math.exp(-dt * 3.4);
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.vy += 210 * dt;
        p.vx *= slow;
        p.vy *= slow;
        p.x += (p.vx + this.wind * 12) * dt;
        p.y += p.vy * dt;
        if ((p.t -= dt * 0.75) < 0 || (p.vy > 0 && p.y > st.low - 1)) puffs.splice(i, 1);
      }
      for (let i = clods.length - 1; i >= 0; i--) {
        const k = clods[i];
        const y0 = k.y;
        k.vy += GR * 0.75 * dt;
        k.x += k.vx * dt;
        k.y += k.vy * dt;
        k.a += k.va * dt;
        const v = st.view;
        if (k.x < v.l + 2 || k.x > v.r - 2) {
          k.vx *= -0.3;
          k.x = clamp(k.x, v.l + 2, v.r - 2);
        }
        const { roof } = this;
        if (roof && !k.off && k.vy > 0 && roof.has(k.x)) {
          const y = roof.top(k.x);
          if (y0 + k.r * 0.5 <= y + 2 && k.y + k.r * 0.5 >= y) {
            roof.put(k.x, k.vol * 0.8, k.r * 1.5 + 6);
            this.puff(k.x, y - 1, 3, 0.5);
            clods.splice(i, 1);
            continue;
          }
        }
        const hit = k.vy > 0 ? st.cross(k.x, y0 + k.r * 0.5, k.y + k.r * 0.5) : null;
        if (hit) {
          const D = this.drift(hit.g);
          D.put(k.x, k.vol * 0.9, k.r * 1.5 + 4);
          this.puff(k.x, hit.y - 1, Math.min(9, 2 + (k.r * 0.6) | 0), 0.55 + Math.min(0.6, k.vy / 1600), k.vx * 0.2);
          clods.splice(i, 1);
        } else if (k.y > v.b + 30) clods.splice(i, 1);
      }
      // 벽에 붙은 눈은 천천히 흘러내리다 떨어진다
      for (let i = this.splats.length - 1; i >= 0; i--) {
        const s = this.splats[i];
        s.age += dt;
        s.y += (3 + s.age * s.age * 1.6) * dt;
        if (s.age < s.life && s.y < st.low - s.r) continue;
        this.clod(s.side > 0 ? st.view.l + 4 : st.view.r - 4, s.y, s.side * 14, 20, s.r * s.r * 0.9, true);
        this.splats.splice(i, 1);
      }
    }

    /* ── 눈덩이 모양 ───────────────────────────── */
    /** 넓이 area의 덩어리를 만든다. rough는 울퉁불퉁한 정도, long은 길쭉한 정도 */
    make(g, x, y, area, { rough = 0.13, long = 0.14, tilt = 0, parts = 3 } = {}) {
      const b = {
        g,
        x,
        y,
        vx: 0,
        vy: 0,
        a: 0, // 구른 각도
        w: 0,
        r: new Float32Array(SEG),
        seed: rand(99),
        rest: 0, // 멈춘 뒤 지난 시간
        cover: 0, // 위에 덮인 눈
        stuck: 0, // 얼어붙은 정도
        sink: 0.1,
        turn: 0,
        air: !g,
        damp: this.slush ? 0.7 : 0,
        cx: 0,
        marks: Array.from({ length: 26 }, () => ({ a: rand(TAU), d: Math.sqrt(rand(0.02, 0.86)), s: rand(0.012, 0.036), t: Math.random() < 0.4 })),
        lumps: Array.from({ length: 13 }, (_, i) => ({ a: (i / 13) * TAU * 2.6 + rand(-0.3, 0.3), d: Math.sqrt((i + 0.6) / 13) * 0.86, s: rand(0.15, 0.29), k: rand(0.5, 1) })),
      };
      const s = b.seed;
      const R = Math.sqrt(area / Math.PI);
      for (let k = 0; k < SEG; k++) {
        const t = k * STEP;
        const lump = Math.sin(t * parts + s) * 0.55 + Math.sin(t * (parts + 2) + s * 2.3) * 0.35 + Math.sin(t * 7 + s * 3.7) * 0.2;
        b.r[k] = R * (1 + long * Math.cos(2 * (t - tilt)) + rough * lump);
      }
      this.weigh(b, area);
      return b;
    }
    /** 넓이와 평균 반지름을 다시 셈한다. area를 주면 그 넓이에 맞춘다 */
    weigh(b, area) {
      let a = 0;
      let top = 0;
      for (let k = 0; k < SEG; k++) {
        a += b.r[k] * b.r[k];
        top = Math.max(top, b.r[k]);
      }
      a *= STEP / 2;
      if (area) {
        const k = Math.sqrt(area / a);
        for (let i = 0; i < SEG; i++) b.r[i] *= k;
        a = area;
        top *= k;
      }
      b.area = a;
      b.mean = Math.sqrt(a / Math.PI);
      b.far = top;
    }
    /** 화면에서 본 방향 t의 반지름 */
    rad(b, t) {
      let p = (t - b.a) / STEP;
      p -= Math.floor(p / SEG) * SEG;
      const i = p | 0;
      return lerp(b.r[i % SEG], b.r[(i + 1) % SEG], p - i);
    }
    /** (x, a)일 때 중심이 놓이는 높이. 가장 먼저 바닥에 닿는 쪽이 받친다 */
    support(b, x, a, out, g = b.g) {
      const D = this.drift(g);
      const firm = 0.74 - b.sink;
      let y = 1e9;
      for (let k = 0; k < SEG; k++) {
        const t = k * STEP + a;
        const s = Math.sin(t);
        if (s < -0.25) continue;
        const px = x + b.r[k] * Math.cos(t);
        if (px < g.x0 || px > g.x1) continue;
        const deep = D ? Math.max(0, D.at(px)) : 0;
        const h = g.base(px) - Math.max(deep * firm, deep - b.mean * 0.45) + b.sink * b.mean * 0.42 - b.r[k] * s;
        if (h < y) {
          y = h;
          if (out) {
            out.cx = px - x;
            out.cy = b.r[k] * s;
            out.k = k;
          }
        }
      }
      return y;
    }

    /* ── 구르기 ───────────────────────────────── */
    stepBall(b, dt) {
      const { st } = this;
      const { umb } = st;
      if (b.g?.id === 'roof' && !b.held) {
        if (!b.g.on) this.drop(b);
        else {
          b.x += umb.mx; // 우산이 움직이면 함께 움직인다
          b.y += umb.my;
        }
      }
      if (b.sq) b.sq = Math.abs(b.sq) < 0.004 ? 0 : b.sq * Math.exp(-dt * 7);
      if (b.forming && !b.held && (b.form += dt) < 0.3) this.press(b, dt); // 짧게 눌러도 한 줌은 뭉쳐진다
      else if (!b.held) b.forming = false;
      if (b.held) return this.carry(b, dt);
      if (b.on) return this.climb(b, dt);
      if (b.air) return this.fly(b, dt);

      const pushed = st.time - (b.pushed ?? -9) < 0.06;
      const moving = Math.abs(b.vx) > 2 || pushed;
      if (!moving) b.whole = false;
      if (moving && b.whole) {
        // 눈사람은 구르지 않고 선 채로 미끄러지다 멈춘다
        b.vx *= Math.exp(-dt * 6);
        if (Math.abs(b.vx) < 4) b.vx = b.whole = 0;
        b.x += b.vx * dt;
        if (this.walls(b)) return;
        const y = this.support(b, b.x, b.a);
        if (y > 1e8) return this.drop(b);
        b.y += (y - b.y) * ease(dt, 30);
        return;
      }
      if (!b.whole && this.rider(b)) {
        // 위에 누가 앉은 몸은 비탈이나 얼음 위에서도 저절로 움직이지 않는다
        b.vx = 0;
        b.calm = true;
        return this.settle(b, dt);
      }
      if (moving || !b.calm) {
        const out = {};
        const y = this.support(b, b.x, b.a, out);
        if (y > 1e8 || (b.g !== st.floor && Math.abs(out.cx) > b.mean * 0.8 && Math.sign(out.cx) !== Math.sign(b.x - (b.g.x0 + b.g.x1) / 2))) return this.drop(b); // 끝을 벗어났다
        b.y += (y - b.y) * ease(dt, 60);
        b.cx = out.cx;
        const arm = clamp(out.cy, b.mean * 0.5, b.mean * 1.6);
        // 모양과 바닥의 기울기 때문에 낮은 쪽으로 기운다
        const e = 1.6;
        const slope = (this.support(b, b.x + e, b.a + e / arm) - this.support(b, b.x - e, b.a - e / arm)) / (2 * e);
        const pull = clamp(slope, -2.5, 2.5) * GR * 0.5;
        const D = this.drift(b.g);
        const deep = D ? D.at(b.x + b.cx) : 0;
        // 눈이 깊을수록 덜 구르고, 드러난 얼음 위에서는 미끄러진다
        const slick = deep < 1.2 && b.g.ice && b.g.ice(b.x) > 1;
        const grip = slick ? 26 : 105 + deep * 4 + (this.temp > 0 && !this.slush ? 40 : 0);
        if (Math.abs(b.vx) < 5 && Math.abs(pull) < grip * 0.62 && !pushed) {
          b.vx = 0;
          b.calm = true;
        } else {
          b.calm = false;
          b.vx += pull * dt;
          if (!pushed) {
            // 빠를 때는 눈에 파묻혀 줄고, 거의 멈추면 납작한 쪽을 찾아 기우뚱거린다
            const f = (grip * lerp(0.42, 1, clamp(Math.abs(b.vx) / 90, 0, 1)) + Math.abs(b.vx) * 0.9) * dt;
            b.vx = Math.abs(b.vx) <= f ? 0 : b.vx - Math.sign(b.vx) * f;
          }
        }
        const go = b.vx * dt;
        if (go) {
          b.x += go;
          b.a = wrap(b.a + go / arm);
          b.turn += Math.abs(go) / arm;
          this.gather(b, go, out.k, D);
          if (Math.abs(b.vx) > 12) {
            b.rest = 0;
            b.stuck = 0;
            b.cover = Math.max(0, b.cover - Math.abs(go) * 0.004);
            b.sink += (0.1 - b.sink) * ease(dt, 4);
          }
        }
        if (this.walls(b)) return;
        if (Math.abs(b.vx) > 280 && this.strike(b)) return;
      }
      if (!moving) this.settle(b, dt);
    }
    drop(b) {
      b.air = true;
      b.g = null;
      b.w = b.whole ? 0 : b.vx / b.mean;
    }
    /** 창의 양쪽 벽. 세게 부딪히면 부서져 벽에 붙는다 */
    walls(b) {
      const v = this.st.view;
      const R = b.mean * 0.9;
      const side = b.x < v.l + R ? 1 : b.x > v.r - R ? -1 : 0;
      if (!side) return false;
      b.x = side > 0 ? v.l + R : v.r - R;
      const hard = -b.vx * side;
      if (hard > this.limit(b)) {
        for (let i = 0; i < 3 && this.splats.length < 24; i++) this.splats.push({ side, y: b.y + rand(-0.9, 0.9) * b.mean, r: b.mean * rand(0.3, 0.62), s: rand(99), age: 0, life: rand(2.6, 6) });
        this.burst(b, side, -0.35, hard);
        return true;
      }
      b.vx = side * Math.max(0, hard) * 0.18;
      return false;
    }
    /** 구른 거리만큼 바닥에 닿은 쪽에 눈이 묻는다 */
    gather(b, go, k, D) {
      const dist = Math.abs(go);
      const { r } = b;
      const m = b.mean;
      if (D && k !== undefined) {
        const half = clamp(m * 0.3, 4, 16);
        const dx = D.dx;
        const c = b.x + b.cx;
        const i0 = Math.max(0, D.idx(c - half));
        const i1 = Math.min(D.n - 1, D.idx(c + half));
        const room = clamp(1.15 - m / this.rMax(b.g), 0, 1);
        const roof = D.id === 'roof'; // 지붕의 눈은 얇으니 훑는 대로 거의 다 붙는다
        const bite = Math.min(0.3, (dist / (2 * half)) * (roof ? 1.3 : 0.5) * room);
        let sum = 0;
        for (let i = i0; i <= i1; i++) {
          const v = D.d[i] - 0.8;
          if (v <= 0) continue;
          sum += v * bite;
          D.d[i] -= v * bite + v * Math.min(0.2, (dist / (2 * half)) * 0.2); // 나머지는 눌려 다져진다
        }
        const add = sum * dx * (roof ? 1.35 : 0.62) * (0.22 + 1.5 * noise(b.seed + b.turn * 1.25) ** 1.4); // 골고루 묻지 않아 한쪽이 부푼다
        if (add > 0) {
          const wide = clamp((half * 1.25) / (m * STEP), 2.6, 5);
          const reach = Math.ceil(wide * 2.2);
          const most = m * 1.24; // 혹처럼 튀어나온 곳에는 더 붙지 않고 옆으로 뭉개진다
          let w = 0;
          for (let j = -reach; j <= reach; j++) w += Math.exp(-((j / wide) ** 2) / 2) * clamp((most - r[(k + j + SEG) % SEG]) / (m * 0.2), 0.04, 1);
          for (let j = -reach; j <= reach; j++) {
            const q = (k + j + SEG) % SEG;
            r[q] += (add * Math.exp(-((j / wide) ** 2) / 2) * clamp((most - r[q]) / (m * 0.2), 0.04, 1)) / (w * Math.max(4, r[q]) * STEP);
          }
        }
      }
      // 튀어나온 곳은 바닥에 눌려 들어가고 그만큼 다른 곳이 차오른다
      let lost = 0;
      const press = Math.min(0.5, dist * 0.0052);
      if (k !== undefined)
        for (let j = -4; j <= 4; j++) {
          const q = (k + j + SEG) % SEG;
          const more = r[q] - m * 1.05;
          if (more <= 0) continue;
          const cut = more * press * (1 - Math.abs(j) / 6);
          lost += cut * r[q] * STEP;
          r[q] -= cut;
        }
      const back = lost / (m * TAU);
      const soft = Math.min(0.24, dist * 0.0034);
      let prev = r[SEG - 1];
      const first = r[0];
      for (let i = 0; i < SEG; i++) {
        const v = r[i];
        const next = i === SEG - 1 ? first : r[i + 1];
        r[i] = v + back + soft * (prev + next - 2 * v);
        prev = v;
      }
      this.weigh(b);
      const top = this.rMax(b.g || this.st.bar);
      if (b.mean > top) this.weigh(b, top * top * Math.PI);
    }

    /** 멈춰 있는 동안: 지난 시간만큼 주저앉고, 덮이고, 얼어붙는다 */
    settle(b, dt) {
      const { r } = b;
      const m = b.mean;
      const { st } = this;
      b.rest += dt;
      const warm = clamp((this.temp + 9) / 9, 0.3, 1.5); // 포근할수록 잘 주저앉는다
      const sag = 0.05 + 0.17 * (1 - Math.exp((-b.rest * warm) / 38));
      const s = m * (1 - sag);
      const cover = clamp(0.3 * m, 2, 11);
      const shade = st.shaded(b.x, b.y - m - 3, st.slant || 0);
      const fall = shade || this.rest || this.rider(b) ? 0 : lerp(0.1, 0.36, this.level) * (this.thaw ? this.thaw.cold : 1) * dt * clamp(1 - b.cover / cover, 0, 1);
      if (fall && b.glaze) b.glaze = Math.max(0, b.glaze - dt * 0.02);
      let moved = 0;
      for (let k = 0; k < SEG; k++) {
        const t = k * STEP + b.a;
        const off = Math.abs(wrap(t - DOWN));
        if (off < 1.1) {
          const lim = s / Math.cos(off);
          if (r[k] > lim) {
            const n = Math.max(lim, r[k] - (r[k] - lim) * Math.min(1, dt * 0.55 * warm) - 0);
            moved += ((r[k] * r[k] - n * n) / 2) * STEP;
            r[k] = n;
          }
        } else if (fall && off > 1.8) r[k] += fall * -Math.cos(off) * (0.85 + 0.3 * noise(k * 0.9 + b.seed));
      }
      b.cover += fall;
      if (moved > 0) {
        // 눌린 만큼 옆으로 퍼진다
        let w = 0;
        for (let k = 0; k < SEG; k++) {
          const off = Math.abs(wrap(k * STEP + b.a - DOWN));
          if (off > 0.95 && off < 2) w += Math.sin(((off - 0.95) / 1.05) * Math.PI) * Math.max(4, r[k]) * STEP;
        }
        for (let k = 0; k < SEG; k++) {
          const off = Math.abs(wrap(k * STEP + b.a - DOWN));
          if (off > 0.95 && off < 2) r[k] += (moved * Math.sin(((off - 0.95) / 1.05) * Math.PI)) / w;
        }
      }
      if (moved > 0 || fall) {
        const soft = Math.min(0.1, dt * 0.05);
        let prev = r[SEG - 1];
        const first = r[0];
        for (let i = 0; i < SEG; i++) {
          const v = r[i];
          r[i] = v + soft * (prev + (i === SEG - 1 ? first : r[i + 1]) - 2 * v);
          prev = v;
        }
        this.weigh(b);
      }
      b.sink = lerp(0.1, 0.36, 1 - Math.exp(-b.rest / 55)); // 둘레에 눈이 쌓여 조금씩 묻힌다
      b.stuck = b.rest < 2.5 ? 0 : 1 - Math.exp(-(b.rest - 2.5) / (this.temp > 0 ? 40 : 20));
      if (!b.on && b.g) b.y += (this.support(b, b.x, b.a) - b.y) * ease(dt, 6);
    }

    /* ── 떨어지기 ─────────────────────────────── */
    fly(b, dt) {
      const { st } = this;
      const { umb } = st;
      const y0 = b.y;
      b.vy += GR * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (!b.whole && !b.man) b.a = wrap(b.a + b.w * dt);
      if (this.walls(b)) return;
      // 덩이 사이에 끼어 멈추면 옆으로 비집고 나온다. 그래도 못 나오면 바스러진다
      if (Math.abs(b.y - (b.hy ?? 1e9)) > 8) [b.hy, b.hang] = [b.y, 0];
      else if ((b.hang += dt) > 1.2) {
        if (b.hang > 3.5) return this.burst(b, 0, -1, 160);
        b.vx += (Math.sin(b.seed) > 0 ? 1 : -1) * 700 * dt;
      }
      const lid = st.view.t + b.mean * 0.9; // 창의 천장
      if (b.vy < 0 && b.y < lid && y0 >= lid) {
        if (-b.vy > this.limit(b)) return this.burst(b, 0, 1, -b.vy);
        b.vy *= -0.15;
        b.y = lid;
      }
      // 우산: 살살 내려앉으면 지붕에 얹히고, 세게 맞으면 눈덩이만 부서진다
      const k = this.roof && umb.touch(b.x, b.y, b.far, (t) => this.rad(b, t));
      if (!k) b.pass = false;
      else if (!b.pass) {
        const hard = -((b.vx - (umb.vx || 0)) * k.nx + (b.vy - (umb.vy || 0)) * k.ny);
        if (hard > 90) umb.knock(k.nx, k.ny, Math.min(1.4, (hard * b.mean) / 24000));
        if (hard > this.limit(b)) {
          if (k.above) this.roof.put(b.x, b.area * 0.12, b.mean * 1.3);
          return this.burst(b, k.nx, k.ny, hard);
        }
        if (k.above && b.vy > 0 && k.ny < -0.45) return this.crash(b, this.roof, Math.max(0, hard));
        b.x += k.nx * Math.min(6, k.deep);
        b.y += k.ny * Math.min(6, k.deep);
        if (hard > 0) {
          b.vx += k.nx * hard * 1.15;
          b.vy += k.ny * hard * 1.15;
        }
      }
      // 다른 눈덩이: 살살 닿으면 얹히고, 세게 닿으면 무른 쪽이 부서진다
      for (const o of this.balls) {
        if (o === b || o.gone || o.air || o.held) continue;
        const R0 = this.root(o);
        if (R0 === b || R0.held || R0.air) continue;
        const dx = b.x - o.x;
        const dy = b.y - o.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d > b.far + o.far * 1.25) continue;
        const t = Math.atan2(dy, dx);
        const gap = this.skin(o, t) + this.rad(b, t + Math.PI) - d;
        if (gap <= 1) continue;
        const nx = dx / d;
        const ny = dy / d;
        const v = -(b.vx * nx + b.vy * ny);
        const top = ny < -0.6;
        if (v > 0 && this.clash(b, o, v, nx, ny, top ? 1.2 : 1)) {
          if (b.gone) return;
          continue;
        }
        if (top && b.vy >= 0 && !this.rider(o) && this.stack(b, o, Math.atan2(-dy, dx), b.vy)) return;
        b.x += nx * Math.min(gap, 8); // 얹힐 수 없으면 겉을 타고 미끄러진다
        b.y += ny * Math.min(gap, 8);
        if (v > 0) {
          b.vx += nx * v * 1.15;
          b.vy += ny * v * 1.15;
        }
        if (top && Math.abs(nx) < 0.3) b.vx += Math.sign(dx || rand(-1, 1)) * 60;
      }
      if (b.vy < 0) return;
      const foot = this.rad(b, DOWN);
      for (const g of this.lands()) {
        if (g.id === 'roof' || !g.has(b.x)) continue;
        const D = this.drift(g);
        const y = g.top(b.x) + (D ? D.at(b.x) * 0.3 : 0);
        if (y0 + foot * 0.6 > y + 4 || b.y + foot < y) continue;
        // 검색창 옆면에 걸치면 미끄러져 내린다
        if (g === st.bar && (b.x < g.x0 + 4 || b.x > g.x1 - 4)) {
          b.vx += (b.x < st.W / 2 ? -1 : 1) * 40;
          continue;
        }
        return this.crash(b, g, b.vy);
      }
      if (b.y > st.view.b + 120) b.gone = true;
    }
    /** 바닥에 닿음: 살살 내려놓으면 그대로 서고, 떨어뜨리면 부서진다 */
    crash(b, g, v) {
      const D = this.drift(g);
      const y = g.top(b.x);
      const crew = this.crew(b);
      const soft = D ? clamp(D.at(b.x) / 120, 0, 0.22) : 0; // 눈밭이 충격을 조금 받아 준다
      const hard = v * (1 - soft);
      if (hard > this.limit(b) * (crew.length ? 0.85 : 1)) {
        // 눈사람이면 위의 덩이도 같은 빠르기로 떨어져 차례로 부서진다
        for (const k of crew) {
          this.loose(k, rand(-60, 60));
          k.vy = v * 0.9;
        }
        D?.put(b.x, b.area * 0.1, b.mean * 1.6);
        this.burst(b, clamp(b.vx / 900, -0.5, 0.5), -1, v);
        return;
      }
      if (crew.length && !b.whole) for (const k of crew) this.loose(k, rand(-60, 60));
      if (!b.on) b.man = b.kid = null; // 몸 없이 바닥에 놓인 머리에서는 얼굴이 지워진다
      this.puff(b.x, y - 2, clamp((v * b.mean) / 1400, 1, 26) | 0, 0.7 + v / 1500, b.vx * 0.2);
      // 눌려 조금 납작해진다. 물 먹은 눈일수록 철퍼덕 눌린다
      const flat = clamp((hard - 120) / 1500, 0, 0.3);
      b.g = g;
      b.air = b.soft = false;
      b.vy = 0;
      b.w = 0;
      b.calm = false;
      if (flat > 0.02) {
        const s = b.mean * (1 - flat);
        for (let k = 0; k < SEG; k++) {
          const off = Math.abs(wrap(k * STEP + b.a - DOWN));
          if (off < 1.2) b.r[k] = Math.min(b.r[k], s / Math.cos(off));
          else if (off < 2) b.r[k] *= 1 + flat * 0.3 * Math.sin(((off - 1.2) / 0.8) * Math.PI);
        }
        this.weigh(b, b.area);
      }
      b.vx *= 0.55;
      b.sq = clamp(v / 4200, 0, 0.2);
      b.y = this.support(b, b.x, b.a);
    }
    /* ── 눈덩이끼리 ───────────────────────────── */
    rider(o) {
      return this.balls.find((b) => b.on === o);
    }
    tier(o) {
      let n = 0;
      for (let b = o; b.on; b = b.on) n++;
      return n;
    }
    /** 맨 밑에서 받치는 덩이 */
    root(o) {
      while (o.on) o = o.on;
      return o;
    }
    /** 위에 얹힌 것들. 아래부터 차례로 */
    crew(o) {
      const list = [];
      for (let b = this.rider(o); b; b = this.rider(b)) list.push(b);
      return list;
    }
    /** 털모자까지 셈한 겉면. 아이 눈덩이는 모자 위에 앉는다 */
    skin(o, t) {
      const hat = o.man?.hat || o.kid?.hat;
      return this.rad(o, t) + (hat ? o.mean * 0.2 * smooth(0.45, 0.85, -Math.sin(t)) : 0);
    }

    /** o와 그 아래 어디엔가 얼굴이 있는지 */
    faced(o) {
      for (; o; o = o.on) if (o.man || o.kid) return o;
      return null;
    }
    /** b를 o 위에 얹는다. 어느 덩이도 합치거나 키우거나 줄이지 않는다. 얹을 수 없으면 false */
    stack(b, o, ang, hard) {
      const { st } = this;
      if (b.mean > o.mean * 5) return false;
      if (o.on && !o.man && !o.kid && !this.faced(o.on)) {
        if (Math.abs(o.ang - Math.PI / 2) > 0.62) return false; // 아직 자리를 못 잡고 미끄러지는 중
        this.dress(o); // 막 얹은 머리 위에 바로 또 얹었다
      }
      const below = this.faced(o);
      this.mount(b, o, ang, hard);
      const crowd = [b, ...this.crew(b)];
      if (below && !crowd.some((k) => k.man || k.kid)) {
        const alone = o.kid && !o.on?.limb; // 몸 없이 혼자 앉아 있던 아이
        if (alone) {
          // 아이가 자란다: 밑의 덩이는 몸이 되고, 아이의 얼굴이 새 덩이로 올라간다. 크기는 둘 다 그대로다
          b.kid = o.kid;
          o.kid = null;
          b.kid.hat = b.kid.hat || rand() < 0.75;
          this.glint = { x: b.x, y: b.y, r: Math.max(b.mean, o.mean), at: st.time };
          this.puff(b.x, b.y, 18, 1.1);
        } else {
          const last = (below.man || below.kid).wool;
          b.kid = { wool: (last + 1 + ((rand() * (WOOL.length - 1)) | 0)) % WOOL.length, hat: !!o.limb || (!o.man && !o.kid) }; // 아래와 다른 빛깔
          this.puff(b.x, b.y + b.mean, 6, 0.6);
        }
        b.kid.at = b.kid.joy = st.time;
      }
      if (below) {
        const face = below.man || below.kid;
        if (face) face.joy = st.time; // 아래의 눈사람이 반긴다
        o.sq = 0.08;
        st.opt.onPlay?.();
      }
      this.grown();
      return true;
    }
    /** 쌓인 모양에 맞춰 구실을 정한다: 맨 아래 얼굴은 어른(man), 그 위의 얼굴은 아이(kid), 얼굴을 받친 덩이는 몸(limb) */
    grown() {
      for (const k of this.balls) {
        const up = this.rider(k);
        k.limb = !!(k.on && !k.man && !k.kid && up && (up.man || up.kid));
        if (!k.on && k.g && !k.held) k.man = k.kid = null; // 몸에서 내려와 바닥에 놓인 머리는 다시 눈덩이다
        if (!k.on || (!k.man && !k.kid)) continue;
        const R0 = this.root(k);
        if (R0.held || R0.air) continue;
        const child = !!this.faced(k.on);
        if (child === !!k.kid) continue;
        const { wool, hat, at, joy } = k.man || k.kid;
        k.man = k.kid = null;
        k[child ? 'kid' : 'man'] = { wool, hat, at, joy };
      }
    }
    /** o의 겉면에 얹는다. ang은 o의 중심에서 본 각도(오른쪽 0, 위 π/2, 왼쪽 π) */
    mount(b, o, ang, hard = 0) {
      if (ang < -Math.PI / 2) ang += TAU;
      Object.assign(b, { soft: false, on: o, ang: clamp(ang, -0.8, Math.PI + 0.8), va: 0, air: false, whole: false, g: null, vx: 0, vy: 0, w: 0, still: 0, rest: 0, calm: false });
      if (hard > 160) {
        const s = b.mean * (1 - clamp(hard / 5200, 0, 0.16));
        for (let k = 0; k < SEG; k++) {
          const off = Math.abs(wrap(k * STEP + b.a - DOWN));
          if (off < 1.1) b.r[k] = Math.min(b.r[k], s / Math.cos(off));
        }
        this.weigh(b, b.area); // 눌려도 크기는 줄지 않는다
        this.puff(b.x, b.y + b.mean, 7, 0.6);
      }
    }
    /** 다른 눈덩이 위에 얹혀 있는 상태 */
    climb(b, dt) {
      const o = b.on;
      const R0 = this.root(b);
      if (!this.balls.includes(o) || o.gone || ((R0.held || R0.air) && !R0.whole)) return this.loose(b);
      const out = (a) => this.skin(o, -a) * 0.97 + this.rad(b, Math.PI - a) * (b.limb || b.kid ? 0.9 : 0.95);
      const D = out(b.ang);
      const up = Math.abs(b.ang - Math.PI / 2);
      // 꼭대기 가까이에서는 눈끼리 달라붙어 버티고, 옆면에서는 흘러내린다
      const made = b.man || b.kid || b.limb || this.faced(o);
      const hold = made || up < 0.62;
      if (hold) {
        b.va *= Math.exp(-dt * 13);
        if (made && up > 0.12) b.ang += (Math.PI / 2 - b.ang) * ease(dt, 1.6); // 눈사람은 스스로 중심을 잡는다
      } else b.va = clamp(b.va + ((-GR * Math.cos(b.ang)) / D) * 0.55 * dt, -9, 9);
      const go = b.va * dt;
      b.ang += go;
      if (Math.abs(go) > 1e-5) b.a = wrap(b.a - (go * D) / Math.max(4, b.mean));
      // 막 얹은 머리는 받치던 덩이가 굴러가면 떨어진다
      if (!made && Math.abs(R0.vx) > 60 && !R0.whole) return this.loose(b, R0.vx * 0.3);
      const R = out(b.ang);
      const press = o.sq ? o.mean * o.sq * 1.6 : 0; // 아래가 눌리면 함께 내려앉는다
      b.x = o.x + Math.cos(b.ang) * R;
      b.y = o.y - Math.sin(b.ang) * R + press;
      if (!made && o.g) {
        const G = this.support({ ...b, g: o.g, sink: 0.1 }, b.x, b.a);
        if (G < 1e8 && b.y > G - 0.4) {
          b.y = G;
          Object.assign(b, { on: null, g: o.g, vx: (b.ang < Math.PI / 2 ? 1 : -1) * Math.min(60, Math.abs(b.va) * D), calm: false });
          return;
        }
      }
      if (!made && up > (o.g ? 2.2 : 1.25)) return this.loose(b, Math.cos(b.ang) * 60);
      if (hold && Math.abs(b.va) < 0.05) {
        b.still += dt;
        if (b.still > 0.5 && !made && !o.on && b.mean > 6 && !this.rider(b)) this.dress(b);
        this.settle(b, dt);
        b.sink = 0.1;
        b.stuck = 0;
      } else b.still = 0;
    }
    loose(b, vx = 0) {
      Object.assign(b, { on: null, air: true, g: null, whole: false, limb: false, pass: true, soft: false, vx: vx + (b.on?.vx || 0) * 0.5, vy: 0, w: vx / Math.max(6, b.mean) });
    }
    /** 눈사람 꾸미기 */
    dress(b) {
      if (!b.man) b.man = { wool: (Math.random() * WOOL.length) | 0, hat: Math.random() < 0.55, at: this.st.time };
      this.puff(b.x, b.y, 5, 0.5);
      this.st.opt.onPlay?.();
    }
    touch() {
      const balls = this.balls.filter((b) => !b.on && !b.gone && b.g);
      for (let i = 0; i < balls.length; i++)
        for (let j = i + 1; j < balls.length; j++) {
          const a = balls[i];
          const b = balls[j];
          if (a.held || b.held || a.g !== b.g || a.gone || b.gone) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 1;
          const t = Math.atan2(dy, dx);
          const gap = this.rad(a, t) + this.rad(b, t + Math.PI) - d;
          if (gap <= 0) continue;
          const ma = a.area;
          const mb = b.area;
          const n = Math.sign(dx) || 1;
          if (this.clash(a, b, (a.vx - b.vx) * n, -dx / d, -dy / d)) continue;
          const push = Math.min(gap, 6);
          // 눈사람의 몸은 다른 덩이가 와서 부딪혀도 밀리지 않는다
          const fa = this.rider(a) ? 0 : a.stuck < 0.3 || b.stuck >= 0.3 ? mb / (ma + mb) : 0;
          const fb = this.rider(b) ? 0 : b.stuck < 0.3 || a.stuck >= 0.3 ? ma / (ma + mb) : 0;
          a.x -= n * push * (fa && !fb ? 1 : fa);
          b.x += n * push * (fb && !fa ? 1 : fb);
          a.calm = b.calm = false;
          const rel = (a.vx - b.vx) * n;
          if (rel > 0) {
            const imp = (rel * 1.12) / (1 / ma + 1 / mb);
            if (fa) a.vx -= (imp / ma) * n;
            if (fb) b.vx += (imp / mb) * n;
            if (rel > 200) this.puff((a.x + b.x) / 2, (a.y + b.y) / 2, 6, 0.7);
          }
        }
    }

    /* ── 손 ───────────────────────────────────── */
    /** 누를 수 있는 것: 눈덩이, 그리고 쌓인 눈 */
    hit(x, y) {
      const { st, roof } = this;
      const over = y > -3 && y < st.H + 3 && x > 0 && x < st.W;
      if (st.still && over) return null; // 검색 결과의 검색바에서는 아무것도 잡히지 않는다
      let best = null;
      for (const b of this.balls) {
        if (b.mean < 5 || (this.root(b).g === st.bar && y > 2 && y < st.H && x > 0 && x < st.W)) continue;
        const hat = (b.man?.hat || b.kid?.hat) && Math.abs(x - b.x) < b.mean * 0.7 && y < b.y && y > b.y - b.mean * 1.5;
        const d = Math.hypot(x - b.x, y - b.y);
        if (!hat && d > this.rad(b, Math.atan2(y - b.y, x - b.x)) + 2) continue;
        const k = d / b.mean - this.tier(b) * 0.2;
        if (!best || k < best.k) best = { cursor: 'grab', firm: true, what: 'ball', b, k, roof: !!roof && this.root(b).g === roof };
      }
      if (best) return best;
      if (roof?.has(x)) {
        const deep = roof.at(x);
        const top = roof.base(x);
        if (deep > 1.6 && y > top - deep - 8 && y < top + 6) return { cursor: 'grab', firm: true, what: 'bank', D: roof, roof: true };
      }
      for (const [g, D] of this.drifts) {
        const deep = D.at(x);
        if (deep < 2 || (st.still && g === st.bar)) continue;
        const base = g.base(x);
        if (y > base - deep - 8 && y < (g === st.bar ? 1.5 : g.y + 1)) return { cursor: 'grab', firm: true, what: 'bank', D };
      }
      return null;
    }
    grab(d, p) {
      if (d.what === 'bank') {
        // 혼자 놓인 덩이가 아주 많을 때만 가장 오래된 것을 눈밭으로 돌려보낸다. 눈사람을 이룬 덩이는 세지 않는다
        const idle = this.balls.filter((b) => b.g && !this.rider(b));
        if (idle.length > 40) {
          const old = idle.reduce((a, b) => (b.rest > a.rest ? b : a));
          this.drift(old.g).put(old.x, old.area * 0.8, old.mean * 2);
          old.gone = true;
        }
        const { g } = d.D;
        d.b = this.make(g, p.x, 0, 70, { rough: 0.11, long: 0.14, tilt: rand(TAU), parts: 2 + ((rand() * 3) | 0) });
        d.b.y = this.support(d.b, p.x, 0);
        d.b.forming = true;
        d.b.form = 0;
        this.balls.push(d.b);
        this.puff(p.x, g.top(p.x), 4, 0.45);
      }
      const { b } = d;
      const crew = this.crew(b);
      // 다 만든 눈사람은 몸을 잡으면 통째로 움직인다
      const whole = crew.length > 0 && crew.some((k) => k.man || k.kid);
      if (!whole) for (const k of crew) this.loose(k);
      if (b.on) this.puff(b.x, b.y + b.mean, 6, 0.6);
      if (b.g && b.stuck > 0.1) this.crack(b);
      b.sq = d.what === 'bank' ? 0 : 0.07;
      Object.assign(b, { held: true, soft: false, whole, lift: !b.g, on: null, air: false, vx: 0, vy: 0, pass: false, rest: 0, stuck: 0, calm: false, gx: b.x - p.x, gy: b.y - p.y, base: Math.min(p.y, this.st.low + 2) });
    }
    /** 얼어붙은 밑동이 떨어진다 */
    crack(b) {
      const D = this.drift(b.g);
      if (b.g.id === 'roof') return;
      const y = b.g.top(b.x);
      this.puff(b.x - b.mean * 0.5, y, 6, 0.8);
      this.puff(b.x + b.mean * 0.5, y, 6, 0.8);
      for (let i = Math.max(0, D.idx(b.x - b.mean * 0.5)); i <= Math.min(D.n - 1, D.idx(b.x + b.mean * 0.5)); i++) D.d[i] *= 0.78;
    }
    /** 모난 데를 k만큼 고르게 편다 */
    round(b, k) {
      const { r } = b;
      let prev = r[SEG - 1];
      const first = r[0];
      for (let i = 0; i < SEG; i++) {
        const v = r[i];
        r[i] = v + k * (prev + (i === SEG - 1 ? first : r[i + 1]) - 2 * v);
        prev = v;
      }
    }
    /** 누르고 있는 동안 둘레의 눈이 손 아래로 모여 뭉친다 */
    press(b, dt) {
      if (!b.g) return;
      const D = this.drift(b.g);
      const bar = b.g !== this.st.floor;
      const { dx } = D;
      const goal = 70 + (b.g.id === 'roof' ? 430 : bar ? 250 : 640) * (1 - Math.exp(-b.form / 0.2)) + Math.min(2.4, b.form) * (bar ? 60 : 170);
      let need = Math.min(goal - b.area, dt * 5200) / 0.62;
      if (need <= 0) return;
      const w = lerp(16, bar ? 34 : 54, clamp(b.form / 0.6, 0, 1));
      const i0 = Math.max(0, D.idx(b.x - w));
      const i1 = Math.min(D.n - 1, D.idx(b.x + w));
      let sum = 0;
      const bit = (i) => Math.max(0, D.d[i] - 1) * (1 - ((D.x0 + i * dx - b.x) / (w + 3)) ** 2);
      for (let i = i0; i <= i1; i++) sum += bit(i) * dx;
      if (sum < 8) return;
      const k = Math.min(0.3, need / sum);
      for (let i = i0; i <= i1; i++) D.d[i] -= bit(i) * k;
      need = sum * k * 0.62;
      this.round(b, Math.min(0.2, dt * 5));
      this.weigh(b, b.area + need);
      if (Math.random() < dt * 14) this.puff(b.x + rand(-w, w) * 0.6, b.g.top(b.x), 1, 0.4);
    }
    /** 손에 쥔 눈덩이. 바닥에 닿아 있으면 구르고, 들어 올리면 따라 올라온다 */
    carry(b, dt) {
      const { st } = this;
      const p = st.ptr;
      const v = st.view;
      const x0 = b.x;
      const y0 = b.y;
      if (b.forming) {
        b.form += dt;
        this.press(b, dt);
        if (Math.abs(p.x + b.gx - b.x) > 16) b.forming = false;
      }
      const heavy = b.whole ? this.crew(b).reduce((a, k) => a + k.area, b.area) : b.area;
      const k = ease(dt, 27 / (0.9 + Math.sqrt(heavy / Math.PI) / 62)); // 클수록 묵직하게 따라온다
      const R = b.mean * 0.9;
      const tx = clamp(p.x + b.gx, v.l + R, v.r - R);
      const pc = Math.min(p.y, st.low + 2);
      if (!b.lift) {
        b.base = Math.max(b.base, pc);
        const out = {};
        this.support(b, b.x, b.a, out);
        const arm = clamp(out.cy ?? b.mean, b.mean * 0.5, b.mean * 1.6);
        const go = clamp((tx - b.x) * k, -1700 * dt, 1700 * dt);
        b.x += go;
        if (!b.whole && Math.abs(go) > 0.01) {
          b.a = wrap(b.a + go / arm);
          b.turn += Math.abs(go) / arm;
          this.gather(b, go, out.k, this.drift(b.g));
          this.round(b, Math.min(0.24, Math.abs(go) * 0.012)); // 손 안에서는 더 잘 다져진다
          if (b.man && b.turn > 0.6) b.man = null; // 굴리면 얼굴이 눈에 묻힌다
          if (b.kid) b.kid = null;
          b.sink += (0.1 - b.sink) * ease(dt, 4);
          b.cover = Math.max(0, b.cover - Math.abs(go) * 0.004);
          if (Math.random() < Math.abs(go) * 0.03) this.puff(b.x - Math.sign(go) * b.mean * 0.7, b.g.top(b.x), 1, 0.5, go * 6);
        }
        const y = this.support(b, b.x, b.a);
        const off = y > 1e8 || (b.g !== st.floor && (!b.g.has(b.x) || b.x < b.g.x0 + b.mean * 0.2 || b.x > b.g.x1 - b.mean * 0.2));
        if (off || b.base - pc > 9) {
          if (!off) this.puff(b.x, b.y + b.mean * 0.8, 6, 0.6);
          Object.assign(b, { lift: true, g: null, forming: false, gy: b.y - (off ? p.y : b.base) }); // 손과의 거리는 처음 잡은 그대로
        } else b.y += (y - b.y) * ease(dt, 60);
      } else {
        b.x += (tx - b.x) * k;
        b.y += (p.y + b.gy - b.y) * k;
        for (const g of this.lands()) {
          if (!g.has(b.x)) continue;
          const y = this.support(b, b.x, b.a, null, g);
          if (y > 1e8 || y0 > y + 3 || b.y < y || p.y + b.gy < y - 1) continue;
          Object.assign(b, { lift: false, g, y, base: pc });
        }
        if (!b.whole && !b.man && !b.kid) b.a = wrap(b.a + clamp((b.x - x0) / dt, -500, 500) * dt * 0.0016);
      }
      if (Math.hypot(b.vx, b.vy) > 420 && this.strike(b, 2.1)) return; // 손에 쥐고 휘둘러 부딪혀도 무른 쪽이 부서진다
      this.bump(b, dt);
      b.vx = lerp(b.vx, (b.x - x0) / dt, 0.35);
      b.vy = lerp(b.vy, (b.y - y0) / dt, 0.35);
    }
    /** 손에 쥔 덩이가 다른 덩이에 닿음: 겉면을 타고 넘거나, 옆에서 밀어 굴린다 */
    bump(b, dt) {
      const { st } = this;
      for (const o of this.balls) {
        if (o === b || o.held || o.gone || o.air || this.root(o) === b) continue;
        const dx = b.x - o.x;
        const dy = b.y - o.y;
        const d = Math.hypot(dx, dy) || 1;
        const t = Math.atan2(dy, dx);
        const gap = this.skin(o, t) + this.rad(b, t + Math.PI) - d - 1;
        if (gap <= 0) continue;
        const nx = dx / d;
        const ny = dy / d;
        const solid = o.on || this.rider(o); // 눈사람은 밀리지 않는다
        if (!b.lift && !solid && Math.abs(ny) < 0.8) {
          const s = clamp(b.area / (b.area + o.area), 0.12, 0.8);
          o.x -= Math.sign(nx) * gap * s;
          o.vx = -Math.sign(nx) * Math.min(420, Math.abs(b.vx)) * s;
          o.a = wrap(o.a - (Math.sign(nx) * gap * s) / o.mean);
          o.pushed = st.time;
          o.calm = false;
          o.stuck = o.rest = 0;
          b.x += Math.sign(nx) * gap * (1 - s);
          this.walls(o);
        } else {
          b.x += nx * gap;
          if (b.lift) b.y += ny * gap;
        }
      }
      void dt;
    }
    click(d) {
      if (d.what === 'ball') {
        this.puff(d.b.x, d.b.y - d.b.mean, 6, 0.8);
        const face = d.b.man || d.b.kid;
        if (face) face.joy = this.st.time;
      }
      return false;
    }
    release({ b }) {
      if (!b || b.gone) return;
      b.held = false;
      b.pass = true; // 우산 안쪽에 겹친 채 놓았으면 빠져나올 때까지는 부딪히지 않는다
      if (b.lift) {
        Object.assign(b, { lift: false, air: true, vx: clamp(b.vx, -1700, 1700), vy: clamp(b.vy, -1500, 900) });
        b.w = b.vx / Math.max(14, b.mean) / 2.5;
        b.soft = Math.hypot(b.vx, b.vy) < 620 && this.near(b);
        if (b.soft) Object.assign(b, { vx: b.vx * 0.15, vy: clamp(b.vy, -30, 40), w: 0 });
      } else {
        b.vx = clamp(b.vx, -900, 900);
        b.vy = 0;
      }
    }
    /** 놓은 자리가 받쳐 줄 것의 바로 위인지. 그러면 던진 것이 아니라 내려놓은 것으로 본다 */
    near(b) {
      const foot = b.y + this.rad(b, DOWN);
      for (const o of this.balls) {
        if (o === b || o.gone || o.air || this.root(o) === b || this.rider(o) || Math.abs(b.x - o.x) > o.mean * 0.8) continue;
        const gap = o.y - this.skin(o, -DOWN) - foot;
        if (gap > -o.mean * 0.6 && gap < 72) return true;
      }
      return this.lands().some((g) => {
        const gap = g.has(b.x) ? g.top(b.x) - foot : 1e3;
        return gap > -20 && gap < 34;
      });
    }
    /** 눈사람을 두 번 누르면 목도리와 모자를 바꾼다 */
    twice({ b }) {
      const m = b?.man || b?.kid;
      if (!m) return;
      m.wool = (m.wool + 1) % WOOL.length;
      m.hat = !m.hat;
    }
    /** 진눈깨비의 빗방울이 눈덩이에 맞으면 그 자리가 녹고 겉이 반들거린다 */
    drench(x, y) {
      for (const b of this.balls) {
        const dx = x - b.x;
        const dy = y - b.y;
        const m = b.mean + 2;
        if (dy > 0 || dx > m || dx < -m || dx * dx + dy * dy > m * m) continue;
        b.glaze = Math.min(1, (b.glaze || 0) + 0.03);
        b.full ??= b.mean;
        if (b.mean > Math.max(7, b.full * 0.86)) {
          // 눈덩이와 눈사람은 비를 맞아도 모양을 지킨 채 조금 작아질 뿐 사라지지 않는다
          const cut = 1 - 0.022 / b.mean;
          for (let q = 0; q < SEG; q++) b.r[q] *= cut;
          this.weigh(b);
        }
        return true;
      }
      return false;
    }
    shift(dx, dy) {
      N.slide(this.flakes, dx, dy);
      N.slide(this.puffs, dx, dy);
      N.slide(this.clods, dx, dy);
      N.slide(this.splats, 0, dy);
      const u = this.st.umb;
      N.slide(
        this.balls.filter((b) => {
          const { g } = this.root(b);
          return g !== this.st.bar && !(g?.id === 'roof' && u.mode === 'up'); // 검색창에 딸린 것은 이미 함께 움직인다
        }),
        dx,
        dy
      );
      this.drift(this.st.floor).rebase();
    }

    typed(x) {
      const D = this.drift(this.st.bar);
      if (D.at(x) > 1.5) this.puff(x, this.st.bar.top(x) - 1, 2, 0.6);
    }
    tap(x) {
      // 검색창을 누르면 윗눈이 조금 흔들려 떨어진다
      const D = this.drift(this.st.bar);
      for (let i = 0; i < 3; i++) this.puff(clamp(x + rand(-34, 34), 4, this.st.W - 4), this.st.bar.y - D.at(x), 2, 0.6);
    }

    save() {
      const list = this.balls.filter((b) => !b.gone && b.mean > 3).slice(0, 90);
      return {
        thaw: this.thaw?.save(),
        bank: { bar: this.drift(this.st.bar).pack(48), floor: this.drift(this.st.floor).pack(128) },
        balls: this.pack(list),
      };
    }
    pack(list) {
      const v = this.st.view;
      const n = (k, q = 10) => Math.round(k * q) / q;
      const kept = this.kept || [];
      return list
        .map((b) => ({
          id: b.g?.id || null,
          x: n((b.x - v.l) / (v.r - v.l), 1e4),
          area: Math.round(b.area),
          a: n(b.a, 100),
          r: Array.from(b.r, (k) => n(k)),
          rest: Math.round(b.rest),
          cover: n(b.cover),
          turn: n(Math.min(20, b.turn)),
          on: b.on ? list.indexOf(b.on) : -1,
          ang: b.on ? n(b.ang, 100) : 0,
          man: b.man && { wool: b.man.wool, hat: b.man.hat },
          kid: b.kid && { wool: b.kid.wool, hat: b.kid.hat },
          wet: n(this.wet(b), 100),
        }))
        .concat(kept.map((s) => ({ ...s, on: s.on < 0 ? -1 : s.on + list.length })));
    }
    restore(saved) {
      const { st } = this;
      if (!saved?.balls) return;
      const v = st.view;
      const list = [];
      let from = saved.balls;
      if (st.still) {
        // 검색창 위에 만든 것은 검색 결과에 보이지 않지만, 첫 화면으로 돌아가면 그대로 있다
        const root = (s) => (s.on >= 0 && from[s.on] ? root(from[s.on]) : s);
        const split = (yes) => {
          const part = from.filter((s) => (root(s).id === 'bar') === yes);
          return part.map((s) => ({ ...s, on: s.on < 0 ? -1 : part.indexOf(from[s.on]) }));
        };
        this.kept = split(true);
        from = split(false);
      }
      for (const s of from) {
        if (!(s.area > 0) || s.r?.length !== SEG) return;
        const x = lerp(v.l, v.r, s.x);
        const g = s.on >= 0 ? null : s.id === 'roof' && this.roof?.has(x) ? this.roof : s.id === 'bar' ? st.bar : st.floor;
        const b = this.make(g, x, 0, s.area);
        b.damp = s.wet || 0;
        b.r = Float32Array.from(s.r);
        Object.assign(b, { a: s.a, rest: s.rest, cover: s.cover, turn: s.turn, air: false });
        this.weigh(b);
        list.push(b);
      }
      from.forEach((s, i) => {
        const b = list[i];
        if (s.on >= 0 && list[s.on]) {
          b.on = list[s.on];
          b.ang = s.ang;
          b.va = 0;
          b.still = 1;
          if (s.man) b.man = { ...s.man, at: -9 };
          if (s.kid) b.kid = { ...s.kid, at: -9 };
        } else if (b.g) {
          b.x = clamp(b.x, b.g.x0 + b.mean * 0.5, b.g.x1 - b.mean * 0.5);
          b.y = this.support(b, b.x, b.a);
          b.calm = true;
        }
      });
      this.balls = list.filter((b) => b.g || b.on);
      this.grown();
      // 자리를 비운 동안 지난 시간만큼 주저앉고 눈이 덮인다
      for (let t = 0; t < Math.min(600, st.away || 0); t += 2) for (const b of this.balls) this.settle(b, 2);
    }

    /* ── 매 순간 ──────────────────────────────── */
    step(dt) {
      this.thaw?.step(dt);
      for (const [g, D] of this.drifts) if (g.silt && (this.beat = ((this.beat || 0) + 1) % 10) < 2) D.rebase();
      if (this.rest && this.temp > 1) for (const D of this.drifts.values()) for (let i = 0; i < D.n; i++) if (D.d[i] > 0) D.d[i] = Math.max(0, D.d[i] - dt * 0.03); // 포근하면 서서히 녹는다
      const rate = this.rest ? 0 : this.thaw ? 1.25 * this.thaw.cold ** 1.5 : lerp(0.12, 0.5, this.level);
      // 보는 앞에서 눈이 내리기 시작했으면 처음에는 빨리 쌓인다
      const hurry = this.st.live && !this.thaw ? lerp(4, 1, smooth(10, 26, (this.age = (this.age || 0) + dt))) : 1;
      for (const [g, D] of this.drifts) D.step(dt, hurry * rate * (g === this.st.bar ? 0.5 : 0.8));
      this.stepFlakes(dt);
      this.stepBits(dt);
      if (this.st.umb) this.swat(this.st.umb);
      // 받치는 것부터 움직여야 위의 것이 같은 순간에 따라온다
      this.balls.sort((a, b) => this.tier(a) - this.tier(b));
      for (const b of [...this.balls]) if (!b.gone) this.stepBall(b, dt);
      if (this.balls.length > 1) this.touch();
      this.grown();
      if (this.balls.some((b) => b.gone)) this.balls = this.balls.filter((b) => !b.gone);
      for (const b of this.balls) if (b.lean) b.lean = Math.abs(b.lean) < 0.002 ? 0 : b.lean * Math.exp(-dt * 9);
    }
    frame(dt) {
      const p = this.st.ptr;
      const face = this.balls.find((b) => b.man || b.kid);
      if (!face) return;
      const here = Math.hypot(p.x - face.x, p.y - face.y) < 520 ? 1 : 0;
      const k = ease(dt, 5);
      this.look.x += (clamp((p.x - face.x) / 160, -1, 1) * here - this.look.x) * k;
      this.look.y += (clamp((p.y - face.y) / 160, -1, 1) * here - this.look.y) * k;
    }

    /* ── 그리기 ───────────────────────────────── */
    flurry(c, far) {
      const img = flakeSprite(this.st.outDark);
      c.globalAlpha = (far ? 0.6 : 1) * (this.st.busy ? 0.85 : 1);
      const a = c.globalAlpha;
      for (const f of this.flakes) {
        if (f.far !== far) continue;
        if (this.st.gut) c.globalAlpha = a * lerp(0.6, 1, this.st.airy(f.x)); // 글 위에서는 옅게
        c.drawImage(img, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      }
      c.globalAlpha = 1;
    }
    back(c) {
      this.flurry(c, true);
    }
    mid(c) {
      const pal = N.snowTone(this.st.outDark);
      // 받치는 것부터 위로 그린다. 눈밭을 나중에 덮어 밑동이 눈에 묻혀 보이게 한다
      c.save();
      if (this.st.lift) {
        c.beginPath(); // 띄운 바닥 아래로는 비어져 나가지 않게
        const v = this.st.view;
        c.rect(v.l, v.t, v.r - v.l, this.st.low - v.t);
        c.clip();
      }
      for (const b of this.balls) if (!this.root(b).held) this.figure(c, b, pal);
      for (const D of this.drifts.values()) this.bank(c, D, pal);
      this.thaw?.draw(c);
      c.restore();
      for (const k of this.clods) this.lump(c, k, pal);
      for (const s of this.splats) this.splat(c, s, pal);
    }
    /** 눈밭 밑동의 색. 아래까지 눈으로 채웠을 때는 그대로 이어지도록 밝게 둔다 */
    get base() {
      const pal = N.snowTone(this.st.outDark);
      return this.st.filled ? pal.base : pal.low;
    }
    /** 덩이 하나와 거기 딸린 얼굴, 팔. 아래에서 위로 차례로 불린다 */
    figure(c, b, pal) {
      const face = b.man || b.kid;
      if (face && b.on && (b.man || b.on.limb)) this.arms(c, b.on, pal);
      this.ball(c, b, pal);
      if (face) this.face(c, b, face);
    }
    front(c) {
      const pal = N.snowTone(this.st.outDark);
      for (const b of this.balls) if (this.root(b).held) this.figure(c, b, pal);
      this.gleam(c);
      this.thaw?.films(c);
      this.flurry(c, false);
      const img = flakeSprite(this.st.outDark);
      for (const p of this.puffs) {
        c.globalAlpha = clamp(p.t * 1.6, 0, 1);
        c.drawImage(img, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
      }
      c.globalAlpha = 1;
    }
    /** 아이가 자라는 순간 번지는 반짝임 */
    gleam(c) {
      const g = this.glint;
      if (!g) return;
      const t = (this.st.time - g.at) / 0.9;
      if (t > 1) return (this.glint = null);
      const e = 1 - (1 - t) ** 3;
      c.save();
      c.strokeStyle = c.fillStyle = this.st.outDark ? '#ffe9b8' : '#e2a33c';
      c.lineCap = 'round';
      c.globalAlpha = 1 - t;
      c.lineWidth = 2;
      c.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + 0.3;
        const r = g.r * lerp(0.9, 2.3, e);
        const l = g.r * 0.34 * (1 - t) * (i % 2 ? 0.55 : 1);
        c.moveTo(g.x + Math.cos(a) * r, g.y + Math.sin(a) * r);
        c.lineTo(g.x + Math.cos(a) * (r + l), g.y + Math.sin(a) * (r + l));
      }
      c.stroke();
      c.restore();
    }
    /** 쌓인 눈 */
    bank(c, D, pal) {
      const { g } = D;
      const y0 = g.y - (D.floor ? (this.slush ? 30 : 44) : 17);
      const f = c.createLinearGradient(0, y0, 0, g.y + (D.floor ? 0 : 6));
      f.addColorStop(0, pal.top);
      f.addColorStop(this.slush ? 0.7 : 0.45, pal.top);
      f.addColorStop(1, D.floor ? this.base : pal.low);
      D.body(c);
      c.fillStyle = f;
      c.fill();
      c.save();
      c.clip();
      // 가장자리로 갈수록 둥글게 넘어가는 두께감
      c.lineJoin = 'round';
      for (const [w, a] of D.floor
        ? [
            [30, 0.035],
            [23, 0.04],
            [17, 0.05],
            [12, 0.055],
            [8, 0.065],
            [4.6, 0.09],
          ]
        : [
            [11, 0.06],
            [7, 0.08],
            [3.6, 0.13],
          ]) {
        c.beginPath();
        D.line(c);
        c.lineWidth = w;
        c.strokeStyle = this.st.outDark ? `rgba(120,142,172,${a})` : `rgba(140,166,198,${a})`;
        c.stroke();
      }
      for (const b of this.balls) if (b.g === g && !b.held) this.shadow(c, b, D, pal);
      c.beginPath();
      D.line(c);
      c.lineWidth = 1.7;
      c.strokeStyle = pal.edge;
      c.stroke();
      c.restore();
    }
    outline(c, b, k = 1) {
      const X = (i) => {
        const t = i * STEP + b.a + (b.lean || 0);
        return b.x + b.r[i] * k * Math.cos(t);
      };
      const Y = (i) => {
        const t = i * STEP + b.a + (b.lean || 0);
        return b.y + b.r[i] * k * Math.sin(t);
      };
      let px = X(0);
      let py = Y(0);
      c.moveTo((X(SEG - 1) + px) / 2, (Y(SEG - 1) + py) / 2);
      for (let i = 1; i <= SEG; i++) {
        const x = X(i % SEG);
        const y = Y(i % SEG);
        c.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
        px = x;
        py = y;
      }
      c.closePath();
    }
    /** 눈덩이 밑동에 지는 그늘. 눈밭 위에만 그려진다 */
    shadow(c, b, D, pal) {
      const y = D.g.top(clamp(b.x, D.x0, D.x1));
      const g = c.createRadialGradient(0, 0, 0.1, 0, 0, 1);
      g.addColorStop(0, pal.shade);
      g.addColorStop(1, 'rgba(60,84,116,0)');
      c.save();
      c.translate(b.x + b.mean * 0.2, y + b.mean * 0.05);
      c.scale(b.mean * 1.3, Math.max(3, b.mean * 0.42));
      c.fillStyle = g;
      c.fillRect(-1, -1, 2, 2);
      c.restore();
    }
    /** 눈덩이가 많을 때, 가만히 있는 것은 한 번 그린 그림을 다시 쓴다 */
    ball(c, b, pal) {
      if (this.balls.length < 13 || b.held || b.air || b.sq || b.lean || Math.abs(b.vx) > 1) return this.paint(c, b, pal);
      const { st } = this;
      const k = st.dpr;
      let s = b.shot;
      if (!s || st.time > s.until || Math.abs(s.a - b.a) > 0.004 || Math.abs(s.m - b.mean) > 0.12 || Math.abs(s.w - (b.glaze || 0)) > 0.06 || s.k !== k || s.dark !== st.outDark) {
        const half = Math.ceil(b.far + 3);
        const cv = s?.cv || document.createElement('canvas');
        cv.width = cv.height = Math.ceil(half * 2 * k); // 크기를 다시 넣으면 지워진다
        const q = cv.getContext('2d');
        q.setTransform(k, 0, 0, k, (half - b.x) * k, (half - b.y) * k);
        this.paint(q, b, pal);
        s = b.shot = { cv, half, k, a: b.a, m: b.mean, w: b.glaze || 0, dark: st.outDark, until: st.time + rand(1.5, 3) };
      }
      c.drawImage(s.cv, b.x - s.half, b.y - s.half, s.cv.width / k, s.cv.height / k);
    }
    paint(c, b, pal) {
      const { x, y, mean: m } = b;
      const dark = this.st.outDark;
      c.save();
      if (b.sq) {
        c.translate(x, y + m); // 눌리고 늘어나는 탄력
        c.scale(1 + b.sq * 0.7, 1 - b.sq);
        c.translate(-x, -y - m);
      }
      const g = c.createRadialGradient(x - m * 0.38, y - m * 0.5, m * 0.05, x - m * 0.12, y - m * 0.14, m * 1.36);
      g.addColorStop(0, pal.top);
      g.addColorStop(0.5, pal.top);
      g.addColorStop(0.84, pal.low);
      g.addColorStop(1, pal.deep);
      c.beginPath();
      this.outline(c, b);
      c.fillStyle = g;
      c.fill();
      c.save();
      c.clip();
      const ink = dark ? '96,118,148' : '128,156,190';
      // 울퉁불퉁한 가장자리를 따라 안쪽으로 번지는 그늘
      c.lineJoin = 'round';
      for (const [w, a] of [
        [m * 0.5, 0.045],
        [m * 0.3, 0.06],
        [m * 0.14, 0.09],
      ]) {
        c.beginPath();
        this.outline(c, b);
        c.lineWidth = w;
        c.strokeStyle = `rgba(${ink},${a})`;
        c.stroke();
      }
      // 겉의 몽글몽글한 덩이. 자리는 몸과 함께 돌고, 그늘은 늘 오른쪽 아래에 진다
      if (m > 8) {
        c.lineCap = 'round';
        for (const k of b.lumps) {
          const t = k.a + b.a;
          const q = this.rad(b, t) * k.d;
          const px = x + Math.cos(t) * q;
          const py = y + Math.sin(t) * q;
          const w = m * k.s;
          const lit = clamp(0.62 + ((px - x) * 0.45 + (py - y) * 0.7) / m, 0.12, 1.2); // 빛을 덜 받는 쪽일수록 그늘이 짙다
          for (const [lw, a0] of [
            [w * 0.62, 0.05],
            [w * 0.3, 0.07],
          ]) {
            c.strokeStyle = `rgba(${ink},${a0 * k.k * lit * 2.1})`;
            c.lineWidth = lw;
            c.beginPath();
            c.arc(px, py, w * 0.72, -0.25, 1.75);
            c.stroke();
          }
          c.strokeStyle = `rgba(255,255,255,${(dark ? 0.26 : 0.55) * k.k})`;
          c.lineWidth = w * 0.22;
          c.beginPath();
          c.arc(px, py, w * 0.62, 3, 4.6);
          c.stroke();
        }
      }
      // 알갱이
      for (const k of b.marks) {
        const t = k.a + b.a;
        const q = this.rad(b, t) * k.d;
        c.fillStyle = k.t ? pal.lit : `rgba(${ink},.34)`;
        c.beginPath();
        c.arc(x + Math.cos(t) * q, y + Math.sin(t) * q, clamp(m * k.s, 0.45, 1.7), 0, TAU);
        c.fill();
      }
      if (b.glaze > 0.05) {
        // 비를 맞고 언 겉면
        c.fillStyle = `rgba(150,196,230,${0.17 * b.glaze})`;
        c.fillRect(x - m * 1.5, y - m * 1.5, m * 3, m * 3);
        c.lineCap = 'round';
        c.strokeStyle = `rgba(255,255,255,${0.95 * b.glaze})`;
        c.lineWidth = m * 0.1;
        c.beginPath();
        c.arc(x, y, m * 0.74, -2.65, -1.75);
        c.stroke();
        c.beginPath();
        c.arc(x, y, m * 0.74, -1.5, -1.36);
        c.stroke();
      }
      c.beginPath();
      this.outline(c, b);
      c.strokeStyle = b.glaze > 0.3 ? 'rgba(108,158,200,.8)' : pal.edge;
      c.lineWidth = 1.7;
      c.stroke();
      c.restore();
      c.restore();
    }
    lump(c, k, pal) {
      c.save();
      c.translate(k.x, k.y);
      c.rotate(k.a);
      c.beginPath();
      for (let i = 0; i < 7; i++) {
        const t = (i / 7) * TAU;
        const r = k.r * (0.78 + 0.44 * noise(i * 2.3 + k.s));
        c.lineTo(Math.cos(t) * r, Math.sin(t) * r);
      }
      c.closePath();
      c.lineJoin = 'round';
      c.fillStyle = pal.top;
      c.strokeStyle = pal.edge;
      c.lineWidth = 1;
      c.fill();
      c.stroke();
      c.restore();
    }

    /** 창 벽에 납작하게 붙은 눈 */
    splat(c, s, pal) {
      const { view: v } = this.st;
      const x = s.side > 0 ? v.l : v.r;
      const k = Math.min(1, s.age * 9) * (1 - 0.35 * (s.age / s.life));
      c.beginPath();
      c.moveTo(x, s.y - s.r * k);
      for (let i = 0; i <= 8; i++) {
        const a = -Math.PI / 2 + (i / 8) * Math.PI;
        const r = s.r * k * (0.8 + 0.4 * noise(i * 1.9 + s.s));
        const drip = i > 4 ? 1 + 0.25 * Math.min(2, s.age) : 1; // 아래쪽이 흘러내린다
        c.lineTo(x + s.side * Math.cos(a) * r * 0.55, s.y + Math.sin(a) * r * drip);
      }
      c.closePath();
      c.lineJoin = 'round';
      c.fillStyle = pal.top;
      c.strokeStyle = pal.edge;
      c.lineWidth = 1.4;
      c.fill();
      c.stroke();
    }

    /* 눈사람 */
    arms(c, b, pal) {
      if (!b) return;
      const { st } = this;
      const t = st.time;
      const near = Math.hypot(st.ptr.x - b.x, st.ptr.y - b.y) < 150;
      const wave = near ? Math.sin(t * 9) * 0.3 - 0.42 : Math.sin(t * 1.4) * 0.05;
      c.strokeStyle = st.outDark ? '#c9b8a4' : '#6b5545';
      c.lineCap = 'round';
      c.lineWidth = clamp(b.mean * 0.065, 1, 2.6);
      const L = b.mean * 0.92;
      for (const s of [-1, 1]) {
        c.save();
        c.translate(b.x + s * this.rad(b, s > 0 ? -0.28 : Math.PI + 0.28) * 0.84, b.y - b.mean * 0.24);
        c.rotate(s * ((s > 0 ? wave : Math.sin(t * 1.4) * 0.05) - 0.5));
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(s * L, 0);
        c.moveTo(s * L * 0.66, 0);
        c.lineTo(s * L * 0.88, -L * 0.22);
        c.stroke();
        c.restore();
      }
      void pal;
    }
    face(c, b, man) {
      const { st } = this;
      const r = b.mean;
      const baby = !!b.kid; // 아이는 볼이 발그레하고 코가 작다
      const joy = st.time - (man.joy ?? -9) < 1.7;
      const pop = smooth(0, 0.45, st.time - man.at);
      const color = WOOL[man.wool % WOOL.length];
      const o = b.on;
      // 목도리: 두 덩이가 맞닿은 자리에 두른다
      const tied = o && (!baby || o.limb); // 몸이 없는 아이 눈덩이는 아직 목도리를 두르지 못한다
      const nx = o ? lerp(b.x, o.x, 0.42) : b.x;
      const ny = b.y + r * 0.74;
      const w = r * 0.82 * pop;
      const h = clamp(r * 0.3, 2.4, 11);
      const flap = Math.sin(st.time * 2.4) * 0.1 + this.wind * 0.3;
      c.save();
      if (!tied) c.globalAlpha = 0;
      c.translate(nx, ny);
      if (o) c.rotate((b.x - o.x) / (r * 7));
      c.fillStyle = color;
      c.save();
      c.translate(w * 0.48, h * 0.3);
      c.rotate(-0.14 - flap);
      c.beginPath();
      c.roundRect(-h * 0.46, 0, h * 0.92, r * 0.86 * pop, h * 0.3);
      c.fill();
      c.fillStyle = 'rgba(0,0,0,.12)';
      c.fill();
      c.restore();
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(-w, -h * 0.4);
      c.quadraticCurveTo(0, h * 0.55, w, -h * 0.4);
      c.quadraticCurveTo(w * 1.08, h * 0.2, w * 0.94, h * 0.6);
      c.quadraticCurveTo(0, h * 1.5, -w * 0.94, h * 0.6);
      c.quadraticCurveTo(-w * 1.08, h * 0.2, -w, -h * 0.4);
      c.fill();
      c.restore();

      const lx = this.look.x * r * 0.22;
      const ly = Math.max(man.hat ? -0.02 : -0.12, this.look.y * 0.16) * r;
      c.save();
      c.translate(b.x, b.y);
      const e = clamp(r * (baby ? 0.1 : 0.085), 0.9, 4) * pop;
      const blink = st.time % 4.3 < 0.12 ? 0.15 : 1;
      c.fillStyle = '#2f2e2b';
      if (baby) {
        c.fillStyle = 'rgba(232,120,110,.34)';
        for (const s of [-1, 1]) {
          c.beginPath();
          c.ellipse(lx + s * r * 0.52, ly + r * 0.14, r * 0.17 * pop, r * 0.11 * pop, 0, 0, TAU);
          c.fill();
        }
        c.fillStyle = '#2f2e2b';
      }
      c.strokeStyle = '#2f2e2b';
      c.lineCap = 'round';
      for (const s of [-1, 1]) {
        c.beginPath();
        if (joy) {
          c.lineWidth = Math.max(1, e * 0.7); // 웃는 눈
          c.arc(lx + s * r * 0.3, ly - r * 0.06, e * 1.5, Math.PI * 1.12, Math.PI * 1.88);
          c.stroke();
        } else {
          c.ellipse(lx + s * r * 0.3, ly - r * 0.12, e, e * blink, 0, 0, TAU);
          c.fill();
        }
      }
      if (baby || joy) {
        c.lineWidth = Math.max(0.9, r * 0.06);
        c.beginPath();
        c.arc(lx, ly + r * 0.2, r * (joy ? 0.2 : 0.13) * pop, 0.35, Math.PI - 0.35);
        c.stroke();
      }
      // 당근 코: 마우스 쪽을 가리킨다
      const dir = this.look.x < -0.3 ? -1 : 1;
      const cx = lx * 1.1;
      const cy = ly + r * 0.07;
      const len = r * (0.42 + 0.14 * Math.abs(this.look.x)) * pop * (baby ? 0.5 : 1);
      const t = clamp(r * (baby ? 0.075 : 0.1), 0.8, 4.2) * pop;
      c.fillStyle = '#dd8447';
      c.beginPath();
      c.moveTo(cx, cy - t);
      c.quadraticCurveTo(cx + dir * len * 0.7, cy - t * 0.3, cx + dir * len, cy + r * (0.05 + this.look.y * 0.18));
      c.quadraticCurveTo(cx + dir * len * 0.5, cy + t * 0.9, cx, cy + t);
      c.arc(cx, cy, t, Math.PI / 2, -Math.PI / 2, dir > 0);
      c.fill();
      if (man.hat) {
        const H = this.rad(b, -DOWN) / r; // 머리 모양에 맞춰 얹는다
        c.scale(pop, pop);
        c.translate(0, -r * (H - 1));
        c.rotate(-0.08);
        c.fillStyle = color;
        c.beginPath();
        c.arc(0, -r * 0.36, r * 0.86, Math.PI, 0);
        c.quadraticCurveTo(0, -r * 0.16, -r * 0.86, -r * 0.36);
        c.fill();
        if (!this.rider(b)) {
          c.beginPath(); // 위에 누가 앉으면 방울은 눌려 보이지 않는다
          c.arc(0, -r * 1.26, r * 0.17, 0, TAU);
          c.fill();
        }
        c.fillStyle = 'rgba(0,0,0,.10)';
        c.beginPath();
        c.moveTo(-r * 0.86, -r * 0.36);
        c.quadraticCurveTo(0, -r * 0.16, r * 0.86, -r * 0.36);
        c.quadraticCurveTo(r * 0.9, -r * 0.5, r * 0.82, -r * 0.62);
        c.quadraticCurveTo(0, -r * 0.42, -r * 0.82, -r * 0.62);
        c.quadraticCurveTo(-r * 0.9, -r * 0.5, -r * 0.86, -r * 0.36);
        c.fill();
      }
      c.restore();
    }
  }

  N.Snow = Snow;
  void pick;
})();

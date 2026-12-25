/* 날씨 검색창 엔진 — 맑은 낮(해, 햇살 속 먼지, 따뜻할 때만 꽃과 나비)과 맑은 밤(달, 별, 별자리) */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N || N.Sun) return;
  const { TAU, clamp, lerp, rand, pick, smooth, ease, sprite } = N.u;

  /** 빛무리: 화면에 번지는 부드러운 원 */
  const glow = (c, x, y, r, rgb, a) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${a})`);
    g.addColorStop(0.35, `rgba(${rgb},${a * 0.42})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  };

  N.drawSun = (c, x, y, r, t, alpha = 1, dark = false, wide = false) => {
    c.save();
    c.globalAlpha = alpha;
    glow(c, x, y, r * (wide ? 4.6 : 3.4) * (1 + 0.03 * Math.sin(t * 1.1)), '255,184,92', dark ? 0.4 : 0.42);
    const g = c.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, '#ffd48a');
    g.addColorStop(1, '#f7a751');
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
    c.restore();
  };

  /** 삭망월로 계산한 오늘의 달 모양 (0 삭 → 0.5 보름 → 1 삭) */
  N.moonPhase = (date = new Date()) => {
    const days = (date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 864e5;
    const p = (days / 29.530588853) % 1;
    return p < 0 ? p + 1 : p;
  };
  N.drawMoon = (c, x, y, r, phase, alpha = 1, dark = false, wide = false) => {
    const full = 0.5 - Math.cos(TAU * phase) / 2;
    c.save();
    c.globalAlpha = alpha;
    const tint = dark ? '226,230,250' : '150,152,196';
    glow(c, x, y, r * (wide ? 5 : 2.8), tint, 0.1 + 0.26 * full);
    c.translate(x, y);
    c.fillStyle = dark ? 'rgba(170,176,206,.16)' : 'rgba(120,124,160,.18)';
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.fill();
    c.rotate(-0.32);
    const k = Math.cos(TAU * phase);
    c.beginPath();
    if (phase < 0.5) {
      c.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
      c.ellipse(0, 0, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, k > 0);
    } else {
      c.arc(0, 0, r, Math.PI / 2, -Math.PI / 2, false);
      c.ellipse(0, 0, Math.abs(k) * r, r, 0, -Math.PI / 2, Math.PI / 2, k > 0);
    }
    c.closePath();
    c.fillStyle = dark ? '#f4f0e4' : '#e9dcb6';
    c.fill();
    c.clip();
    c.fillStyle = dark ? 'rgba(120,116,104,.13)' : 'rgba(150,124,72,.16)';
    for (const [a, b, s] of [[-0.34, -0.26, 0.24], [0.28, 0.06, 0.32], [-0.14, 0.46, 0.18], [0.36, -0.5, 0.13]]) {
      c.beginPath();
      c.arc(a * r, b * r, s * r, 0, TAU);
      c.fill();
    }
    c.restore();
  };

  /* ── 맑은 낮 ─────────────────────────────────── */
  // 계절마다 다른 꽃. 겨울에는 피지 않는다. n 꽃잎 수, l 길이, w 너비, r 꽃술 크기
  const FLOWERS = {
    spring: [
      { tulip: true, colors: ['#e5877c', '#eab36a', '#e3a6b4'] },
      { n: 5, l: 6, w: 5.2, colors: ['#f0b9c0', '#eca9a4'], core: '#c9786f', r: 1.5 },
      { n: 9, l: 6, w: 2.7, colors: ['#f6efe2'], core: '#e2a33c', r: 2.3 },
    ],
    summer: [
      { n: 13, l: 7, w: 2.8, colors: ['#e9b24a'], core: '#6e5139', r: 3.4 },
      { n: 9, l: 6.2, w: 2.8, colors: ['#f6efe2'], core: '#e2a33c', r: 2.4 },
      { n: 5, l: 6.2, w: 5.6, colors: ['#8ba4d6', '#a39ad0'], core: '#f3e6c2', r: 1.7 },
    ],
    autumn: [
      { n: 8, l: 6.6, w: 4, colors: ['#d98f9d', '#eec7c8', '#c86f7f'], core: '#e2a33c', r: 1.8 },
      { n: 12, l: 6, w: 2.4, colors: ['#dba148', '#cf7f4a'], core: '#a8622f', r: 1.9 },
    ],
  };

  class Sun {
    name = 'sun';
    constructor(st, wx, saved) {
      this.st = st;
      this.season = wx.season || 'spring';
      this.kinds = FLOWERS[this.season];
      this.blooming = !!this.kinds && (wx.temp ?? 18) >= 9; // 추우면 꽃이 피지 않는다
      this.warm = (wx.temp ?? 18) > 12;
      this.prog = clamp(wx.prog ?? 0.68, 0.05, 0.95); // 일출(0)~일몰(1) 사이 어디쯤인지
      this.petals = [];
      this.fly = null;
      this.plants = [];
      this.motes = [];
      this.beams = Array.from({ length: 6 }, (_, i) => ({ a: (i - 2.5) * 0.23 + rand(-0.06, 0.06), w: rand(0.035, 0.085), p: rand(TAU), k: rand(0.55, 1) }));
      this.layout();
      const h = this.home();
      this.x = saved?.x != null ? st.view.l + saved.x * (st.view.r - st.view.l) : h.x;
      this.y = saved?.y != null ? st.view.t + saved.y * (st.view.b - st.view.t) : h.y;
      this.idle_ = saved?.x != null ? 0 : 99; // 손대지 않은 해는 늘 제자리에 있다
      this.nextSeed = 0;
      if (this.blooming) {
        for (const p of saved?.plants || []) {
          const g = st.grounds.find((q) => q.id === p.id);
          if (g) this.plants.push({ ...this.seed(g.x0 + p.x * g.w, g), g: p.g, f: p.f % this.kinds.length, col: p.col, h: p.h });
        }
        if (!this.plants.length) for (let i = 0; i < 22; i++) this.sow(rand(0.3, 1));
      }
    }
    layout() {
      const { st } = this;
      const v = st.view;
      this.r = st.busy ? 14 : clamp((v.r - v.l) * 0.021, 22, 36);
      this.tall = { bar: clamp(st.room * 0.17, 13, 30), floor: st.busy ? 40 : 78 };
      const want = Math.round(clamp(((v.r - v.l) * (v.b - v.t)) / 1e6, 0.1, 3) * (st.busy ? 16 : 46) * (st.calm ? 0.3 : 1));
      while (this.motes.length < want) this.motes.push({ x: rand(v.l, v.r), y: rand(v.t, v.b), vx: 0, vy: 0, r: rand(0.7, 1.9), p: rand(TAU), w: rand(0.3, 0.9), a: rand(0.4, 1) });
      this.motes.length = want;
      if (this.lastW && this.lastW !== st.W) for (const p of this.plants) p.x = p.gd.x0 + p.u * p.gd.w;
      this.lastW = st.W;
    }
    /** 실제 일출·일몰 시각에 맞춘 해의 자리 */
    home() {
      const { W, H, view: v, busy } = this.st;
      if (busy) return v.r - W > 60 ? { x: W + Math.min(56, (v.r - W) / 2), y: H * 0.42 } : { x: W - 40, y: -6 };
      return { x: lerp(v.l + 80, v.r - 80, this.prog), y: v.t + lerp(170, 96, Math.sin(Math.PI * this.prog)) };
    }
    shift(dx, dy) {
      N.slide(this.motes, dx, dy);
      N.slide(this.petals, dx, dy);
      if (this.fly) N.slide([this.fly], dx, dy);
      if (!this.st.busy || this.held) N.slide([this], dx, dy);
      for (const p of this.plants) if (p.gd === this.st.floor) p.x = p.gd.x0 + p.u * p.gd.w;
    }
    lit(x, g) {
      const d = (x - this.x) / (g === this.st.floor ? 210 : 70 + this.st.W * 0.07);
      return Math.exp(-d * d);
    }
    seed(x, g) {
      const f = (Math.random() * this.kinds.length) | 0;
      return { x, gd: g, u: (x - g.x0) / g.w, g: 0, f, col: pick(this.kinds[f].colors), h: rand(0.5, 1), bend: 0, vb: 0, ph: rand(TAU), leaf: rand(0.28, 0.5) };
    }
    size(p) {
      return clamp((p.gd === this.st.floor ? this.tall.floor : this.tall.bar) / 32, 0.6, 1.5);
    }
    sow(g = 0) {
      const { st } = this;
      const gd = st.floor && Math.random() < 0.62 ? st.floor : st.bar;
      const mine = this.plants.filter((p) => p.gd === gd).length;
      if (mine >= gd.w / (gd === st.floor ? 34 : 32)) return;
      const pad = gd === st.floor ? 12 : Math.max(12, gd.a * 0.55);
      const wide = gd === st.floor ? (g ? gd.w * 0.55 : 330) : 190;
      for (let i = 0; i < 8; i++) {
        const x = this.x + (Math.random() + Math.random() + Math.random() - 1.5) * wide;
        if (x < gd.x0 + pad || x > gd.x1 - pad || this.plants.some((p) => p.gd === gd && Math.abs(p.x - x) < 15)) continue;
        this.plants.push({ ...this.seed(x, gd), g });
        return;
      }
    }
    head(p) {
      const h = (p.gd === this.st.floor ? this.tall.floor : this.tall.bar) * p.h * smooth(0, 0.85, p.g);
      const lean = clamp((this.x - p.x) / 700, -0.5, 0.5) * 0.7 + p.bend; // 줄기는 해 쪽으로 기운다
      return { h, lean, x: p.x + Math.sin(lean) * h, y: p.gd.top(p.x) - Math.cos(lean) * h };
    }
    step(dt) {
      const { st } = this;
      const p = st.ptr;
      if (this.held) {
        const k = ease(dt, 16);
        this.x += (clamp(p.x + this.gx, st.view.l + 8, st.view.r - 8) - this.x) * k;
        this.y += (clamp(p.y + this.gy, st.view.t + this.r * 0.6, st.low - 30) - this.y) * k;
        this.idle_ = 0;
      } else if ((this.idle_ += dt) > 40) {
        const h = this.home();
        this.x += (h.x - this.x) * ease(dt, 0.6);
        this.y += (h.y - this.y) * ease(dt, 0.6);
      }
      this.stepMotes(dt);
      if (this.blooming && (this.nextSeed -= dt) < 0) {
        this.nextSeed = rand(0.35, 0.8);
        this.sow();
      }
      for (const f of this.plants) {
        f.g = Math.min(1, f.g + this.lit(f.x, f.gd) * dt * 0.2);
        f.vb += (-f.bend * 60 - f.vb * 4) * dt;
        f.vb += Math.sin(st.time * 1.7 + f.ph) * (0.25 + Math.abs(st.wx?.windX || 0) * 1.6) * dt;
        const y = f.gd.y;
        if (p.fresh && Math.abs(p.x - f.x) < 20 && p.y < y + 6 && p.y > y - (f.gd === st.floor ? this.tall.floor : this.tall.bar) - 14)
          f.vb += clamp(p.vx, -900, 900) * dt * 0.05;
        f.bend = clamp(f.bend + f.vb * dt, -1, 1);
      }
      this.stepFly(dt);
      for (let i = this.petals.length - 1; i >= 0; i--) {
        const q = this.petals[i];
        q.vy += 80 * dt;
        q.vx *= Math.exp(-dt * 1.4);
        q.vy *= Math.exp(-dt * 1.3);
        q.x += (q.vx + Math.sin(st.time * 5 + q.p) * 16) * dt;
        q.y += q.vy * dt;
        q.a += q.va * dt;
        if ((q.t -= dt * 0.36) < 0 || q.y > st.view.b) this.petals.splice(i, 1);
      }
    }
    /* 햇살 속에 떠다니는 먼지. 마우스를 휘저으면 소용돌이친다 */
    stepMotes(dt) {
      const { st } = this;
      const v = st.view;
      const drag = Math.exp(-dt * 1.5);
      for (const m of this.motes) {
        m.vx *= drag;
        m.vy *= drag;
        m.x += (m.vx + Math.sin(st.time * m.w + m.p) * 7 + 3) * dt;
        m.y += (m.vy + Math.cos(st.time * m.w * 1.3 + m.p) * 6 - 1.5) * dt;
        if (m.x > v.r + 6) m.x = v.l - 5;
        if (m.x < v.l - 6) m.x = v.r + 5;
        if (m.y > v.b + 6) m.y = v.t - 5;
        if (m.y < v.t - 6) m.y = v.b + 5;
      }
    }
    sweep(s) {
      const v = Math.hypot(s.vx, s.vy);
      if (v < 40) return;
      for (const m of this.motes) {
        const d = N.gap(s, m.x, m.y);
        if (d > 110) continue;
        const k = Math.min(1, s.dt * 7) * (1 - d / 110);
        const side = Math.sign((m.x - s.x1) * s.vy - (m.y - s.y1) * s.vx) || 1;
        m.vx += (clamp(s.vx, -900, 900) * 0.4 - (side * clamp(s.vy, -600, 600)) * 0.25) * k;
        m.vy += (clamp(s.vy, -900, 900) * 0.4 + (side * clamp(s.vx, -600, 600)) * 0.25) * k;
      }
    }
    /** 해에서 뻗는 햇살 방향으로 얼마나 밝은지 */
    beamAt(x, y) {
      const aim = this.aimed ?? 1.4;
      const dx = x - this.x;
      const dy = y - this.y;
      const d = Math.hypot(dx, dy);
      let a = Math.atan2(dy, dx) - aim;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      let k = 0.16;
      for (const b of this.beams) {
        const q = Math.abs(a - b.a - Math.sin(this.st.time * 0.13 + b.p) * 0.03) / b.w;
        if (q < 1) k = Math.max(k, (1 - q * q) * b.k);
      }
      return k * clamp(1.25 - d / 1500, 0.15, 1);
    }
    /* 햇살은 크고 흐릿하므로 작은 그림판에 그려 화면 크기로 늘린다. 해가 움직일 때만 새로 그린다 */
    frame() {
      const { st } = this;
      if (st.busy && !st.still) return;
      const moved = Math.hypot(this.x - (this.lx ?? 1e4), this.y - (this.ly ?? 1e4)) > 0.4;
      if (!moved && st.time < (this.lit_ || 0) && this.lampKey === `${st.vw}x${st.vh}${st.outDark}`) return;
      this.lx = this.x;
      this.ly = this.y;
      this.lit_ = st.time + 0.25;
      this.light();
    }
    leave() {
      this.lamp?.remove();
      this.lamp = null;
    }
    light() {
      const { st } = this;
      const v = st.view;
      const Q = 5;
      if (!this.lamp) {
        this.lamp = document.createElement('canvas');
        this.lamp.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;';
        st.under.append(this.lamp);
      }
      const key = `${st.vw}x${st.vh}${st.outDark}`;
      if (key !== this.lampKey) {
        this.lampKey = key;
        this.lamp.width = Math.ceil(st.vw / Q);
        this.lamp.height = Math.ceil(st.vh / Q);
        this.lamp.style.width = st.vw + 'px';
        this.lamp.style.height = st.vh + 'px';
      }
      const c = this.lamp.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, this.lamp.width, this.lamp.height);
      c.setTransform(1 / Q, 0, 0, 1 / Q, -v.l / Q, -v.t / Q);
      this.aimed = Math.atan2(lerp(st.H, v.b, 0.6) - this.y, lerp(st.W / 2, this.x, 0.35) - this.x);
      const far = Math.hypot(v.r - v.l, v.b - v.t);
      const rgb = st.outDark ? '255,196,120' : '255,184,84';
      const cone = sprite(`beam-${rgb}`, 256, 128, (q) => {
        // 멀어질수록 넓고 옅어지는 빛줄기 하나
        for (let x = 0; x < 256; x += 2) {
          const u = x / 256;
          const w = 5 + 57 * u;
          const a = (1 - u) ** 1.5 * Math.min(1, u * 9);
          const g = q.createLinearGradient(0, 64 - w, 0, 64 + w);
          for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(${rgb},${(a * (1 - (i / 4 - 1) ** 2) ** 2).toFixed(4)})`);
          q.fillStyle = g;
          q.fillRect(x, 64 - w, 2, w * 2);
        }
      }, 1);
      for (const b of this.beams) {
        const a = this.aimed + b.a + Math.sin(st.time * 0.13 + b.p) * 0.03;
        c.save();
        c.globalAlpha = b.k * (0.82 + 0.18 * Math.sin(st.time * 0.4 + b.p)) * (st.outDark ? 0.2 : 0.26) * (st.busy ? 0.6 : 1);
        c.translate(this.x, this.y);
        c.rotate(a);
        c.drawImage(cone, this.r * 0.8, -far * b.w * 1.5, far * 0.92, far * b.w * 3);
        c.restore();
      }
      const g = c.createRadialGradient(this.x, this.y, this.r, this.x, this.y, far * 0.62);
      const strong = (st.outDark ? 0.1 : 0.13) * (st.busy ? 0.6 : 1);
      g.addColorStop(0, `rgba(${rgb},${strong})`);
      g.addColorStop(0.3, `rgba(${rgb},${strong * 0.36})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      c.fillStyle = g;
      c.fillRect(v.l, v.t, v.r - v.l, v.b - v.t);
    }
    drawMotes(c) {
      c.fillStyle = this.st.outDark ? '#ffe3b0' : '#d9973a';
      for (const m of this.motes) {
        c.globalAlpha = m.a * this.beamAt(m.x, m.y) * (this.st.outDark ? 0.85 : 0.8);
        c.beginPath();
        c.arc(m.x, m.y, m.r, 0, TAU);
        c.fill();
      }
      c.globalAlpha = 1;
    }
    /** 꽃이 넉넉히 피면 나비가 찾아온다 */
    stepFly(dt) {
      const { st } = this;
      const blooms = this.plants.filter((p) => p.g > 0.9);
      if (!this.fly) {
        if (this.warm && blooms.length >= 4 && Math.random() < dt * 0.35)
          this.fly = { x: st.view.l + 10, y: -this.tall.bar * 1.5, vx: 0, vy: 0, to: null, sit: 0, stay: 2, col: pick(['#e2a33c', '#8ba4d6', '#dd9aa2']) };
        return;
      }
      const f = this.fly;
      const scared = Math.hypot(st.ptr.x - f.x, st.ptr.y - f.y) < 44 && st.ptr.fresh;
      if (scared || !f.to || !blooms.includes(f.to)) {
        f.to = pick(blooms) || null;
        f.sit = 0;
        if (scared) f.vy -= 60;
      }
      const goal = f.to ? this.head(f.to) : { x: st.view.r + 60, y: -60 };
      const dx = goal.x - f.x;
      const dy = goal.y - 5 - f.y;
      const d = Math.hypot(dx, dy);
      if (d < 4 && f.to) {
        f.x += dx * ease(dt, 10);
        f.y += dy * ease(dt, 10);
        f.vx = f.vy = 0;
        if ((f.sit += dt) > f.stay) {
          f.stay = rand(1.8, 5);
          f.to = null;
        }
      } else {
        const v = 96;
        f.vx += ((dx / d) * v - f.vx) * ease(dt, 2.4) + Math.sin(st.time * 5.3) * 60 * dt;
        f.vy += ((dy / d) * v - f.vy) * ease(dt, 2.4) + Math.cos(st.time * 7.1) * 170 * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
      }
      f.fast = d >= 4;
      if (!f.to && f.x > st.view.r + 50) this.fly = null;
    }
    hit(x, y) {
      const onBar = x > 0 && x < this.st.W && y > 1 && y < this.st.H;
      if (!onBar && (x - this.x) ** 2 + (y - this.y) ** 2 < (this.r * 1.35) ** 2) return { cursor: 'grab', what: 'sun' };
      if (!onBar)
        for (const p of this.plants) {
          if (p.g < 0.85) continue;
          const h = this.head(p);
          if ((x - h.x) ** 2 + (y - h.y) ** 2 < (7.5 * this.size(p) + 2) ** 2) return { cursor: 'pointer', what: 'flower', p };
        }
      return null;
    }
    grab(d) {
      if (d.what !== 'sun') return;
      this.held = true;
      this.gx = this.x - this.st.ptr.x;
      this.gy = this.y - this.st.ptr.y;
    }
    click(d) {
      if (d.what === 'flower') {
        this.scatter(d.p);
        return true;
      }
      for (const p of this.plants) {
        p.g = Math.min(1, p.g + 0.2);
        p.vb += rand(-2, 2);
      }
      this.pulse = this.st.time;
      return true;
    }
    cancel() {
      this.held = false;
    }
    release() {
      this.held = false;
    }
    twice(h) {
      if (h.what === 'sun') this.idle_ = 99;
    }
    scatter(p) {
      const h = this.head(p);
      for (let i = 0; i < (this.kinds[p.f].n || 6); i++)
        this.petals.push({ x: h.x, y: h.y, vx: rand(-90, 90), vy: rand(-120, -20), a: rand(TAU), va: rand(-5, 5), p: rand(TAU), t: 1, col: p.col, s: this.size(p) * rand(0.8, 1.2) });
      p.g = 0.32;
      p.vb = rand(-5, 5);
    }
    typed(x) {
      for (const p of this.plants) {
        const d = Math.abs(p.x - x);
        if (p.gd === this.st.bar && d < 60) p.vb += (p.x < x ? -1 : 1) * (1 - d / 60) * 2.6;
      }
    }
    tap(x) {
      this.typed(x);
    }
    save() {
      const v = this.st.view;
      const moved = this.idle_ < 40;
      return {
        x: moved ? (this.x - v.l) / (v.r - v.l) : null,
        y: moved ? (this.y - v.t) / (v.b - v.t) : null,
        plants: this.plants.map((p) => ({ id: p.gd.id, x: +p.u.toFixed(4), g: +p.g.toFixed(2), f: p.f, col: p.col, h: +p.h.toFixed(2) })),
      };
    }

    back(c) {
      const { st } = this;
      const puff = this.pulse != null ? Math.max(0, 1 - (st.time - this.pulse) * 1.1) : 0;
      if (puff > 0) glow(c, this.x, this.y, this.r * (4 + (1 - puff) * 12), '255,196,110', 0.4 * puff);
      N.drawSun(c, this.x, this.y, this.r * (1 + 0.08 * puff), st.time, 1, st.outDark, !st.busy);
    }
    mid(c) {
      const { st } = this;
      this.drawMotes(c);
      const stem = st.outDark ? '#8fae88' : '#7d9f78';
      c.lineCap = 'round';
      for (const p of this.plants) {
        const h = this.head(p);
        const y0 = p.gd.top(p.x);
        const big = this.size(p);
        c.strokeStyle = c.fillStyle = stem;
        c.lineWidth = lerp(0.9, 1.5, p.g) * clamp(big, 0.8, 1.3);
        c.beginPath();
        c.moveTo(p.x, y0 + 1);
        c.quadraticCurveTo(p.x + Math.sin(h.lean * 0.35) * h.h * 0.5, y0 - h.h * 0.55, h.x, h.y);
        c.stroke();
        const L = smooth(0.02, 0.5, p.g);
        for (const s of [-1, 1]) {
          const q = p.g < 0.3 ? 1 : s < 0 ? p.leaf : p.leaf + 0.18;
          c.save();
          c.translate(lerp(p.x, h.x, q * 0.8), lerp(y0, h.y, q));
          c.rotate(s * (0.95 - 0.2 * p.g) + h.lean);
          const n = (3 + 4.6 * p.g) * L * big;
          c.beginPath();
          c.moveTo(0, 0);
          c.quadraticCurveTo(-n * 0.42, -n * 0.6, 0, -n * 1.4);
          c.quadraticCurveTo(n * 0.42, -n * 0.6, 0, 0);
          c.fill();
          c.restore();
        }
        this.bloom(c, p, h, big);
      }
      for (const q of this.petals) {
        c.save();
        c.translate(q.x, q.y);
        c.rotate(q.a);
        c.globalAlpha = clamp(q.t * 2, 0, 1);
        c.fillStyle = q.col;
        c.beginPath();
        c.ellipse(0, 0, 1.8 * q.s, 3.2 * q.s, 0, 0, TAU);
        c.fill();
        c.restore();
      }
      if (this.fly) this.drawFly(c, this.fly);
    }
    bloom(c, p, h, big) {
      const b = smooth(0.62, 1, p.g);
      if (b <= 0) return;
      const k = this.kinds[p.f];
      const s = big * lerp(0.35, 1, b);
      c.save();
      c.translate(h.x, h.y);
      c.rotate(h.lean * 1.1);
      c.scale(s, s);
      c.fillStyle = p.col;
      const pale = p.col === '#f6efe2' && !this.st.outDark;
      if (pale) {
        c.shadowColor = 'rgba(96,84,60,.34)'; // 흰 꽃은 옅은 그늘로 드러낸다
        c.shadowBlur = 2.5 * this.st.dpr;
      }
      if (k.tulip) {
        c.beginPath();
        c.moveTo(0, 2);
        c.bezierCurveTo(-7.4, 1.6, -6.4, -6, -4.4, -9);
        c.quadraticCurveTo(-2.4, -8, -1.8, -6.2);
        c.quadraticCurveTo(-0.8, -9, 0, -10);
        c.quadraticCurveTo(0.8, -9, 1.8, -6.2);
        c.quadraticCurveTo(2.4, -8, 4.4, -9);
        c.bezierCurveTo(6.4, -6, 7.4, 1.6, 0, 2);
        c.fill();
        c.fillStyle = 'rgba(255,255,255,.18)';
        c.beginPath();
        c.moveTo(0, 2);
        c.bezierCurveTo(-4.4, 0.4, -3, -7, 0, -10);
        c.bezierCurveTo(3, -7, 4.4, 0.4, 0, 2);
        c.fill();
      } else {
        c.beginPath();
        for (let i = 0; i < k.n; i++) {
          const a = (i / k.n) * TAU + p.ph;
          c.moveTo(0, 0);
          c.ellipse(Math.cos(a) * k.l * 0.56, Math.sin(a) * k.l * 0.56, k.l * 0.5, k.w / 2, a, 0, TAU);
        }
        c.fill();
        c.shadowColor = 'transparent';
        c.fillStyle = k.core;
        c.beginPath();
        c.arc(0, 0, k.r, 0, TAU);
        c.fill();
      }
      c.restore();
    }
    drawFly(c, f) {
      const t = this.st.time;
      const flap = f.fast ? Math.abs(Math.sin(t * 17)) : 0.35 + 0.65 * Math.abs(Math.sin(t * 2.4));
      c.save();
      c.translate(f.x, f.y);
      c.rotate(clamp(f.vx / 200, -0.5, 0.5));
      c.scale(1.35, 1.35);
      c.fillStyle = f.col;
      for (const s of [-1, 1]) {
        c.save();
        c.scale(s * lerp(0.25, 1, flap), 1);
        c.beginPath();
        c.ellipse(3.4, -2.2, 3.7, 2.8, -0.5, 0, TAU);
        c.ellipse(2.7, 2, 2.5, 2.1, 0.5, 0, TAU);
        c.fill();
        c.restore();
      }
      c.strokeStyle = this.st.outDark ? '#efe9dc' : '#46423b';
      c.lineWidth = 1;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(0, -3);
      c.lineTo(0, 3);
      c.stroke();
      c.restore();
    }
  }

  /* ── 맑은 밤 ─────────────────────────────────── */
  class Night {
    name = 'night';
    constructor(st, wx, saved) {
      this.st = st;
      this.prog = clamp(wx.prog ?? 0.7, 0.06, 0.94);
      this.phase = N.moonPhase();
      this.fallen = [];
      this.links = [];
      this.chain = null;
      this.meteors = [];
      this.dust = [];
      this.nextMeteor = rand(5, 10);
      this.layout();
      const h = this.home();
      this.x = h.x;
      this.y = h.y;
      this.idle_ = 99;
      for (const s of saved?.fallen || []) {
        const x = st.view.l + s.x * (st.view.r - st.view.l);
        const g = st.grounds.find((q) => q.id === s.id && q.has(x)) || st.floor || st.bar;
        this.fallen.push({ x: clamp(x, g.x0 + 6, g.x1 - 6), y: g.top(x) - s.r - 2, vx: 0, vy: 0, r: s.r, a: s.a, col: s.col });
      }
    }
    layout() {
      const { st } = this;
      const { view: v, W, H } = st;
      const roomy = !st.busy;
      this.r = roomy ? clamp((v.r - v.l) * 0.019, 20, 32) : 13;
      this.colors = st.outDark ? ['#ffffff', '#fbe9c4', '#d5dcf6'] : ['#c99a45', '#8286bb', '#a795c4'];
      // 글을 읽는 페이지에서는 검색창 오른쪽 빈자리에만 별을 띄운다
      const area = roomy ? { x0: v.l + 14, x1: v.r - 14, y0: v.t + 14, y1: st.low - 84 } : { x0: W + 20, x1: Math.min(v.r - 12, W + 420), y0: v.t + 8, y1: H + 4 };
      const key = [area.x0 - v.l, area.x1 - v.l, area.y0 - v.t, area.y1 - v.t].map((n) => Math.round(n / 40)).join() + (st.gut || '');
      if (key !== this.key) {
        this.key = key;
        this.sky = [];
        this.links = [];
        const size = Math.max(0, area.x1 - area.x0) * Math.max(0, area.y1 - area.y0);
        const want = Math.round(clamp(size / (roomy ? 9500 : 3000), size > 2000 ? 6 : 0, 120));
        for (let tries = 0; this.sky.length < want && tries < 1500; tries++) {
          const x = rand(area.x0, area.x1);
          const y = rand(area.y0, area.y1);
          if (x > -34 && x < W + 34 && y > (roomy ? -120 : -7) && y < (roomy ? H + 190 : H + 6)) continue;
          if (this.sky.some((s) => (s.x - x) ** 2 + (s.y - y) ** 2 < 30 ** 2) || (st.busy && st.taken(x, y))) continue;
          const m = Math.random();
          this.sky.push({ x, y, r: m > 0.86 ? rand(1.7, 2.4) : rand(0.7, 1.4), col: pick(this.colors), p: rand(TAU), w: rand(0.7, 2.2), gone: 0, big: 0 });
        }
        // 검색 결과에서는 글이 없는 양옆에도 별을 띄운다. 스크롤해도 제자리에 있다
        for (const [a, b] of st.gut ? [[v.l + 12, v.l + st.gut[0]], [v.r - st.gut[1], v.r - 12]] : []) {
          const n = b - a > 40 ? clamp(((b - a) * (v.b - v.t - 190)) / 11000, 3, 46) : 0;
          for (let i = 0; i < n; i++) {
            const m = Math.random();
            this.sky.push({ x: rand(a, b), y: rand(H + 96, v.b - 50), r: m > 0.86 ? rand(1.7, 2.4) : rand(0.7, 1.4), col: pick(this.colors), p: rand(TAU), w: rand(0.7, 2.2), gone: 0, big: 0, fix: true });
          }
        }
      }
    }
    home() {
      const { W, H, view: v, busy } = this.st;
      if (busy) return v.r - W > 60 ? { x: W + Math.min(56, (v.r - W) / 2), y: H * 0.42 } : { x: W - 40, y: -6 };
      return { x: lerp(v.l + 80, v.r - 80, this.prog), y: v.t + lerp(180, 100, Math.sin(Math.PI * this.prog)) };
    }
    step(dt) {
      const { st } = this;
      const p = st.ptr;
      if (this.held === 'moon') {
        const k = ease(dt, 16);
        this.x += (clamp(p.x + this.gx, st.view.l + 8, st.view.r - 8) - this.x) * k;
        this.y += (clamp(p.y + this.gy, st.view.t + this.r * 0.6, st.low - 30) - this.y) * k;
        this.idle_ = 0;
      } else if ((this.idle_ += dt) > 40) {
        const h = this.home();
        this.x += (h.x - this.x) * ease(dt, 0.8);
        this.y += (h.y - this.y) * ease(dt, 0.8);
      }
      for (const s of this.sky) {
        if (s.gone > 0) s.gone -= dt;
        const near = (s.x - p.x) ** 2 + (s.y - p.y) ** 2 < 260;
        s.big += ((near || this.chain?.includes(s) ? 1 : 0) - s.big) * ease(dt, 12);
      }
      for (let i = this.links.length - 1; i >= 0; i--) if ((this.links[i].t -= dt) < 0) this.links.splice(i, 1);
      if ((this.nextMeteor -= dt) < 0) {
        this.nextMeteor = rand(9, 17);
        if (!st.calm && !(st.busy && !st.still)) this.meteor();
      }
      for (let i = this.meteors.length - 1; i >= 0; i--) {
        const m = this.meteors[i];
        if ((m.wait -= dt) > 0) continue;
        const y0 = m.y;
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        m.t += dt;
        const hit = st.cross(m.x, y0, m.y);
        if (hit) {
          this.sparkle(m.x, hit.y, 10, m.col);
          this.meteors.splice(i, 1);
        } else if (m.y > st.view.b || m.x > st.view.r + 200 || m.x < st.view.l - 200) this.meteors.splice(i, 1);
      }
      for (let i = this.fallen.length - 1; i >= 0; i--) {
        const f = this.fallen[i];
        if (f.held) {
          const k = ease(dt, 24);
          f.x += (p.x - f.x) * k;
          f.y += (p.y - f.y) * k;
          f.vx = p.vx * 0.7;
          f.vy = p.vy * 0.7;
          continue;
        }
        // 마우스가 스치면 굴러간다
        if (p.fresh && !st.drag && Math.hypot(p.x - f.x, p.y - f.y) < f.r + 14) f.vx += (clamp(p.vx, -700, 700) - f.vx) * ease(dt, 14);
        const hard = N.tumble(st, f, dt, { bounce: 0.46, grip: 1.1, sink: 0.84 });
        if (hard > 160) this.sparkle(f.x, f.y + f.r, 4, f.col);
        for (const o of this.fallen) {
          if (o === f || o.held) continue;
          const dx = o.x - f.x;
          const dy = o.y - f.y;
          const d = Math.hypot(dx, dy) || 1;
          const gap = (o.r + f.r) * 0.9 - d;
          if (gap <= 0) continue;
          const nx = dx / d;
          const ny = dy / d;
          f.x -= nx * gap * 0.5;
          f.y -= ny * gap * 0.5;
          o.x += nx * gap * 0.5;
          o.y += ny * gap * 0.5;
          const rel = (f.vx - o.vx) * nx + (f.vy - o.vy) * ny;
          if (rel > 0) {
            f.vx -= rel * nx * 0.7;
            f.vy -= rel * ny * 0.7;
            o.vx += rel * nx * 0.7;
            o.vy += rel * ny * 0.7;
          }
        }
        if (f.y > st.view.b + 40) this.fallen.splice(i, 1);
      }
      for (let i = this.dust.length - 1; i >= 0; i--) {
        const q = this.dust[i];
        q.vy += 180 * dt;
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        if ((q.t -= dt * 1.5) < 0) this.dust.splice(i, 1);
      }
    }
    shift(dx, dy) {
      N.slide(this.sky.filter((s) => s.fix || !this.st.busy), dx, dy);
      N.slide(this.meteors, dx, dy);
      N.slide(this.dust, dx, dy);
      N.slide(this.fallen.filter((f) => f.y > this.st.H), dx, dy);
      if (!this.st.busy || this.held) N.slide([this], dx, dy);
    }
    sparkle(x, y, n, col) {
      for (let i = 0; i < n && this.dust.length < 90; i++) {
        const a = -Math.PI / 2 + rand(-1.4, 1.4);
        const s = rand(30, 140);
        this.dust.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: rand(0.7, 1.7), t: 1, col });
      }
    }
    meteor(wait = 0) {
      const { st } = this;
      const v = st.view;
      const dir = Math.random() < 0.5 ? 1 : -1;
      const s = rand(620, 860);
      const a = rand(0.42, 0.75);
      const g = st.floor && Math.random() < 0.6 ? st.floor : st.bar;
      let aim = rand(g.x0 + g.w * 0.1, g.x1 - g.w * 0.1);
      if (st.gut && st.gut[1] > 90) aim = v.r - rand(20, st.gut[1]); // 글을 가로지르지 않게 빈자리로 떨어진다
      const y = v.t - 6;
      this.meteors.push({ x: aim - (dir * (g.y - y)) / Math.tan(a), y, vx: dir * Math.cos(a) * s, vy: Math.sin(a) * s, t: 0, wait, col: pick(this.colors) });
    }
    hit(x, y) {
      const onBar = x > 0 && x < this.st.W && y > 1 && y < this.st.H;
      if (onBar) return null;
      for (const f of this.fallen) if ((x - f.x) ** 2 + (y - f.y) ** 2 < (f.r + 4) ** 2) return { cursor: 'grab', what: 'fallen', f };
      if ((x - this.x) ** 2 + (y - this.y) ** 2 < (this.r * 1.2) ** 2) return { cursor: 'grab', what: 'moon' };
      for (const s of this.sky) if (s.gone <= 0 && (x - s.x) ** 2 + (y - s.y) ** 2 < 120) return { cursor: 'pointer', what: 'star', s };
      return null;
    }
    grab(d, p) {
      if (d.what === 'moon') {
        this.held = 'moon';
        this.gx = this.x - p.x;
        this.gy = this.y - p.y;
      } else if (d.what === 'fallen') d.f.held = true;
      else this.chain = [d.s];
    }
    pull(d, p) {
      if (d.what !== 'star') return;
      const last = this.chain[this.chain.length - 1];
      for (const s of this.sky) {
        if (s === last || s.gone > 0 || (s.x - p.x) ** 2 + (s.y - p.y) ** 2 > 200) continue;
        if (this.links.some((l) => (l.a === s && l.b === last) || (l.b === s && l.a === last))) continue;
        this.links.push({ a: last, b: s, t: 60 });
        this.chain.push(s);
        this.sparkle(s.x, s.y, 3, s.col);
        if (this.chain.length === 5) for (let i = 0; i < 4; i++) this.meteor(0.25 + i * 0.28); // 별 다섯을 이으면 별똥별
        break;
      }
    }
    click(d) {
      if (d.what === 'star') {
        const { s } = d;
        this.links = this.links.filter((l) => l.a !== s && l.b !== s);
        if (this.fallen.length >= 14) this.fallen.shift();
        const vx = rand(-40, 40);
        this.fallen.push({ x: s.x, y: s.y, vx, vy: -60, r: s.r * 1.6 + 4.6, a: 0, col: s.col });
        this.sparkle(s.x, s.y, 5, s.col);
        s.gone = 7;
      } else if (d.what === 'moon') for (let i = 0; i < 7; i++) this.meteor(i * 0.2 + rand(0.12));
      else d.f.vy = -260;
      return true;
    }
    cancel(d) {
      this.release(d);
    }
    release(d) {
      if (d.what === 'fallen') {
        d.f.held = false;
        d.f.vx = clamp(d.f.vx, -900, 900);
        d.f.vy = clamp(d.f.vy, -900, 500);
      }
      this.held = null;
      this.chain = null;
    }
    typed(x) {
      this.sparkle(x, this.st.bar.top(x), 2, pick(this.colors));
      for (const f of this.fallen) if (Math.abs(f.x - x) < 36 && !f.held && f.y < 0) f.vy = -90;
    }
    tap(x) {
      this.sparkle(x, this.st.bar.top(x), 6, pick(this.colors));
    }
    save() {
      const v = this.st.view;
      return {
        fallen: this.fallen.map((f) => ({ x: (f.x - v.l) / (v.r - v.l), id: this.st.beneath(f.x, f.y + f.r * 0.5)?.id, r: f.r, a: f.a, col: f.col })),
      };
    }

    back(c) {
      const { st } = this;
      const t = st.time;
      N.drawMoon(c, this.x, this.y, this.r, this.phase, 1, st.outDark, !st.busy);
      c.lineCap = 'round';
      const ink = st.outDark ? '226,230,250' : '122,126,176';
      c.lineWidth = 1;
      for (const l of this.links) {
        c.strokeStyle = `rgba(${ink},${0.6 * clamp(l.t / 6, 0, 1)})`;
        c.beginPath();
        c.moveTo(l.a.x, l.a.y);
        c.lineTo(l.b.x, l.b.y);
        c.stroke();
      }
      if (this.chain) {
        const s = this.chain[this.chain.length - 1];
        c.setLineDash([2, 5]);
        c.strokeStyle = `rgba(${ink},.6)`;
        c.beginPath();
        c.moveTo(s.x, s.y);
        c.lineTo(st.ptr.x, st.ptr.y);
        c.stroke();
        c.setLineDash([]);
      }
      for (const s of this.sky) {
        if (s.gone > 0) continue;
        const dim = clamp(Math.hypot(s.x - this.x, s.y - this.y) / (this.r * 3), 0.1, 1);
        const tw = 0.62 + 0.38 * Math.sin(t * s.w + s.p);
        const r = s.r * (1 + s.big * 0.9);
        c.globalAlpha = tw * dim;
        if (s.r > 1.6 || s.big > 0.1) {
          const k = r * 6;
          c.globalAlpha *= 0.8;
          c.drawImage(halo(s.col), s.x - k, s.y - k, k * 2, k * 2);
          c.globalAlpha = tw * dim;
        }
        c.fillStyle = s.col;
        c.beginPath();
        c.arc(s.x, s.y, r, 0, TAU);
        c.fill();
      }
      c.globalAlpha = 1;
    }
    mid(c) {
      for (const m of this.meteors) {
        if (m.wait > 0) continue;
        const L = Math.min(0.2, m.t);
        const g = c.createLinearGradient(m.x, m.y, m.x - m.vx * L, m.y - m.vy * L);
        g.addColorStop(0, m.col);
        g.addColorStop(1, m.col + '00');
        c.strokeStyle = g;
        c.lineWidth = 1.8;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(m.x, m.y);
        c.lineTo(m.x - m.vx * L, m.y - m.vy * L);
        c.stroke();
      }
    }
    front(c) {
      for (const f of this.fallen) {
        const k = f.r * 3;
        c.globalAlpha = 0.75;
        c.drawImage(halo(f.col), f.x - k, f.y - k, k * 2, k * 2);
        c.globalAlpha = 1;
        c.save();
        c.translate(f.x, f.y);
        c.rotate(f.a || 0);
        c.fillStyle = c.strokeStyle = f.col;
        c.lineJoin = 'round';
        c.lineWidth = f.r * 0.5;
        c.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i / 10) * TAU;
          const l = i % 2 ? f.r * 0.42 : f.r * 0.78;
          c.lineTo(Math.cos(a) * l, Math.sin(a) * l);
        }
        c.closePath();
        c.fill();
        c.stroke();
        c.restore();
      }
      for (const q of this.dust) {
        c.globalAlpha = clamp(q.t * 1.5, 0, 1);
        c.fillStyle = q.col;
        c.beginPath();
        c.arc(q.x, q.y, q.r, 0, TAU);
        c.fill();
      }
      c.globalAlpha = 1;
    }
  }
  const halo = (col) =>
    sprite(`halo${col}`, 48, 48, (q) => {
      const g = q.createRadialGradient(24, 24, 0, 24, 24, 24);
      g.addColorStop(0, col + '88');
      g.addColorStop(0.4, col + '26');
      g.addColorStop(1, col + '00');
      q.fillStyle = g;
      q.fillRect(0, 0, 48, 48);
    }, 1);

  N.Sun = Sun;
  N.Night = Night;
})();

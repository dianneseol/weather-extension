/* 날씨 검색창 엔진 — 우산
 *
 * 비와 눈은 떨어지는 방향을 거슬러 올라가 우산에 막히는 자리(그늘)에는 들지 않습니다.
 * 내리는 그림도, 쌓이는 계산도 모두 shades() 하나로 판단하므로 둘이 어긋나지 않습니다.
 */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N || N.Umbrella) return;
  const { TAU, clamp, lerp, rand, ease, noise, resample } = N.u;

  const COLORS = ['#e2a33c', '#d4705a', '#6d9484', '#5f7fae', '#46474d']; // 겨자, 산호, 세이지, 데님, 먹
  const CELLS = 121;
  const MID = (CELLS - 1) / 2;

  /* 지붕의 옆모습 곡선: 꼭지(0)에서 끝(1)까지의 가로 비율 → 내려온 비율 */
  const DOME = (() => {
    const pts = [];
    for (let i = 0; i <= 60; i++) {
      const s = i / 60;
      const k = 1 - s;
      pts.push([3 * k * k * s * 0.52 + 3 * k * s * s * 0.93 + s ** 3, 3 * k * s * s * 0.46 + s ** 3]);
    }
    const table = new Float32Array(129);
    for (let q = 0, i = 1; q <= 128; q++) {
      const u = q / 128;
      while (i < 60 && pts[i][0] < u) i++;
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      table[q] = lerp(y0, y1, clamp((u - x0) / (x1 - x0 || 1), 0, 1));
    }
    return (u) => table[Math.min(128, (Math.abs(u) * 128 + 0.5) | 0)];
  })();

  /** 우산 지붕. 검색창 윗면이나 바닥처럼 눈이 쌓이고 눈덩이가 구르는 면이다 (Ground와 Drift의 구실을 함께 한다) */
  class Roof {
    id = 'roof';
    ice = null;
    constructor(u) {
      this.u = u;
      this.g = this;
      this.n = CELLS;
    }
    get d() {
      return this.u.load;
    }
    get on() {
      return this.u.on && this.u.open > 0.8;
    }
    get dx() {
      return (2 * this.u.w * this.u.scale * Math.cos(this.u.ang)) / (CELLS - 1);
    }
    get x0() {
      return this.u.x - this.u.w * this.u.scale * Math.cos(this.u.ang);
    }
    get x1() {
      return this.u.x + this.u.w * this.u.scale * Math.cos(this.u.ang);
    }
    get y() {
      return this.u.y;
    }
    has(x) {
      return this.on && x >= this.x0 && x <= this.x1;
    }
    /** 화면의 x가 지붕의 어디인지: 왼쪽 끝 -1, 꼭지 0, 오른쪽 끝 1 */
    at01(x) {
      const { u } = this;
      const k = u.scale;
      const c = Math.cos(u.ang) * k;
      const s = Math.sin(u.ang) * k;
      let p = 0;
      let py = -u.Rh * 0.7;
      for (let i = 0; i < 3; i++) {
        p = clamp((x - u.x + py * s) / c / u.w, -1, 1);
        py = lerp(-u.Rh, u.rimY, DOME(p));
      }
      return p;
    }
    base(x) {
      const { u } = this;
      const p = this.at01(x);
      return u.y + (p * u.w * Math.sin(u.ang) + lerp(-u.Rh, u.rimY, DOME(p)) * Math.cos(u.ang)) * u.scale;
    }
    top(x) {
      return this.base(x) - this.at(x);
    }
    idx(x) {
      return Math.round((this.at01(x) + 1) * MID);
    }
    at(x) {
      if (!this.has(x)) return 0;
      const p = (this.at01(x) + 1) * MID;
      const i = Math.min(CELLS - 2, p | 0);
      return lerp(this.d[i], this.d[i + 1], p - i);
    }
    put(x, vol, half = 8) {
      const { d, dx } = this;
      const c = (this.at01(x) + 1) * MID;
      const m = Math.max(1.5, half / dx);
      let sum = 0;
      const w = (i) => Math.max(0, 1 - ((i - c) / m) ** 2);
      for (let i = Math.max(0, Math.ceil(c - m)); i <= Math.min(CELLS - 1, c + m); i++) sum += w(i);
      if (sum) for (let i = Math.max(0, Math.ceil(c - m)); i <= Math.min(CELLS - 1, c + m); i++) d[i] += (vol / dx / sum) * w(i);
    }
  }

  class Umbrella {
    name = 'umb';
    constructor(st, wx, saved) {
      this.st = st;
      this.wind = clamp(wx.windX || 0, -1, 1);
      this.tint = saved?.tint ?? 0;
      this.size = saved?.size ?? 1;
      // dock: 접어서 옆에 세워 둠, held: 들고 있음, up: 검색창 둘레에 놓음, free: 화면 아무 데나 놓음
      this.mode = ['up', 'free'].includes(saved?.mode) ? saved.mode : 'dock';
      this.at = saved?.at ?? 0.5; // 검색창 너비에 대한 가로 자리
      this.dy = saved?.dy ?? null; // 검색창 위로 띄운 높이. 놓은 적이 없으면 알아서 정한다
      this.spot = saved?.spot ?? null; // 접기 전에 마지막으로 놓았던 곳
      this.open = this.mode === 'dock' ? 0 : 1;
      this.vo = 0;
      this.va = 0;
      this.runs = [];
      this.wet = 0;
      this.load = new Float32Array(CELLS); // 지붕에 쌓인 눈
      if (saved?.load) this.load = resample(Float32Array.from(saved.load), CELLS);
      this.roof = new Roof(this);
      this.mx = this.my = 0; // 이번 순간에 움직인 거리. 지붕 위의 눈덩이가 함께 움직인다
      this.layout();
      if (st.still && this.mode === 'up') {
        // 첫 화면에서 검색창에 씌워 둔 우산은, 검색 결과에서는 검색바를 비켜 오른쪽에 편다. 돌아가면 다시 제자리에 있다
        this.home = saved;
        saved = { ...saved, ...this.beside() };
        this.mode = 'free';
      }
      if (this.mode === 'free') {
        const v = st.view;
        this.fx = lerp(v.l, v.r, saved.fx ?? 0.5);
        this.fy = lerp(v.t, v.b, saved.fy ?? 0.5);
      }
      if (this.spot?.mode === 'free') Object.assign(this.spot, { fx: lerp(st.view.l, st.view.r, this.spot.u), fy: lerp(st.view.t, st.view.b, this.spot.v) });
      const t = this.target();
      this.x = t.x;
      this.y = t.y;
      this.ang = t.a;
      this.prep();
    }
    layout() {
      const { st } = this;
      const { room } = st;
      const h = clamp(Math.min((st.view.b - st.view.t) * 0.11, st.W * 0.155), 52, 98);
      const size = this.size * (st.still ? 0.82 : 1);
      this.Rh = h * lerp(1, size, 0.85);
      this.Rw = clamp(h * 2.3, 60, 250) * size;
      this.stick = clamp(h * 1.02, 32, 88);
      // 검색창 위 공간이 모자라면 씌웠을 때만 작아진다
      this.fitUp = room < this.Rh + 26 ? clamp((room + 8) / (this.Rh + 5), 0.3, 1) : 1;
      this.gap = room < this.Rh + 26 ? -5 : clamp((room - this.Rh) * 0.34, 10, 58);
      this.fit ??= 1;
      this.dock = null;
    }
    /** 검색 결과에서 우산을 처음 펴는 곳: 검색바의 오른쪽, 머리말 바로 아래 */
    beside() {
      const v = this.st.view;
      const w = this.Rw + 12;
      const x = clamp(this.st.W + w, v.l + w, v.r - w);
      const y = Math.min(this.st.H + 52 + this.Rh, v.b - 120);
      return { fx: (x - v.l) / (v.r - v.l), fy: (y - v.t) / (v.b - v.t) };
    }
    /** 다른 버튼이나 링크를 가리지 않는 자리를 골라 세워 둔다 */
    findDock() {
      const { st } = this;
      const { W, H, view, rect } = st;
      const spots = [
        [W + clamp((view.r - W) / 2, 11, 30), H * 0.5 + 4],
        [W - 30, H + 46],
        [-clamp(-view.l / 2, 11, 30), H * 0.5 + 4],
        [30, H + 46],
      ];
      const busy = (x, y) =>
        document
          .elementsFromPoint(rect.left + x, rect.top + y)
          .some((e) => e !== st.host && !st.box.contains(e) && e.closest?.('a,button,input,textarea,select,[role=button]'));
      const ok = spots.filter(([x, y]) => x - 9 > view.l && x + 9 < view.r && y + 34 < view.b);
      const [x, y] = ok.find(([x, y]) => !busy(x, y) && !busy(x, y - 28) && !busy(x, y + 26)) || ok[0] || [W - 30, H + 46];
      return { x, y };
    }
    target() {
      const { st } = this;
      const lean = this.wind * 0.07;
      if (this.mode === 'held') return { x: st.ptr.x + this.gx, y: st.ptr.y + this.gy, a: clamp(st.ptr.vx * 0.0005, -0.5, 0.5) };
      if (this.mode === 'free') {
        const v = st.view;
        this.fx = clamp(this.fx, v.l + 30, v.r - 30);
        this.fy = clamp(this.fy, v.t + this.Rh, Math.max(v.t + this.Rh, st.low - 30));
        return { x: this.fx, y: this.fy + Math.sin(st.time * 1.1) * 2, a: Math.sin(st.time * 0.9) * 0.02 + lean };
      }
      if (this.mode === 'up') return { x: this.at * st.W, y: this.dy ?? -this.gap, a: Math.sin(st.time * 1.2) * 0.012 + lean };
      this.dock ??= this.findDock();
      return { x: this.dock.x, y: this.dock.y - ((this.Rh - this.stick) / 2) * this.small, a: Math.PI - 0.13 };
    }
    get w() {
      return lerp(5.5, this.Rw, Math.min(1.14, this.open));
    }
    /** 지붕 끝의 높이. 접으면 천이 손잡이 쪽까지 내려온다 */
    rim() {
      return lerp(this.stick * 0.4, 0, clamp(this.open, 0, 1));
    }
    get small() {
      return clamp((this.st.still ? 74 : 92) / (this.Rh + this.stick + 12), 0.34, 0.8);
    }
    get scale() {
      return lerp(this.small, 1, clamp(this.open, 0, 1)) * this.fit;
    }
    world(x, y) {
      const c = Math.cos(this.ang) * this.scale;
      const s = Math.sin(this.ang) * this.scale;
      return { x: this.x + x * c - y * s, y: this.y + x * s + y * c };
    }
    local(x, y) {
      const c = Math.cos(-this.ang) / this.scale;
      const s = Math.sin(-this.ang) / this.scale;
      const dx = x - this.x;
      const dy = y - this.y;
      return { x: dx * c - dy * s, y: dx * s + dy * c };
    }
    /** 이번 순간의 변환값을 한 번만 셈해 둔다 (비·눈 수백 개가 함께 쓴다) */
    prep() {
      const k = this.scale;
      this.c = Math.cos(-this.ang) / k;
      this.s = Math.sin(-this.ang) / k;
      this.half = this.w + 1.5;
      this.rimY = this.rim();
      this.on = this.open > 0.5;
    }
    /** (x, y)가 우산 그늘인지. slant는 떨어지는 방향의 기울기(가로/세로) */
    shades(x, y, slant = 0) {
      if (!this.on) return false;
      const { c, s, half, rimY } = this;
      const dx = x - this.x;
      const dy = y - this.y;
      const px = dx * c - dy * s;
      const py = dx * s + dy * c;
      if (py < -this.Rh) return false;
      if (py <= rimY + 0.5) return Math.abs(px) < half && py >= lerp(-this.Rh, rimY, DOME(Math.min(1, Math.abs(px) / half))) - 0.5;
      // 떨어지는 방향을 거슬러 지붕 끝 높이까지 올라가 본다
      const vx = slant * c - s;
      const vy = slant * s + c;
      if (vy < 0.05) return false;
      return Math.abs(px - (vx * (py - rimY)) / vy) < half;
    }
    /** 그늘에 막 들어온 것이 지붕 겉면에 닿은 것이면 그 자리를, 옆으로 든 것이면 null을 돌려준다 */
    catches(x, y0) {
      const p = this.local(x, y0);
      const u = p.x / this.half;
      if (Math.abs(u) > 1) return null;
      const top = lerp(-this.Rh, this.rimY, DOME(u));
      if (p.y > top + 6) return null;
      const q = this.world(p.x, top);
      return { x: q.x, y: q.y, u };
    }

    /** 반지름이 rad(방향)인 덩이가 지붕에 닿았으면 { nx, ny, deep, above }. n은 지붕에서 덩이 쪽 */
    touch(x, y, far, rad) {
      if (!this.on) return null;
      const reach = (this.w + far) * this.scale + 4;
      if (Math.abs(x - this.x) > reach || Math.abs(y - this.y) > this.Rh + reach) return null;
      let best = null;
      for (let i = 0; i < 24; i++) {
        const t = (i / 24) * TAU;
        const r = rad(t);
        const p = this.local(x + Math.cos(t) * r, y + Math.sin(t) * r);
        const q = p.x / this.w;
        if (Math.abs(q) > 1 || p.y > this.rimY + 3) continue;
        const top = lerp(-this.Rh, this.rimY, DOME(q));
        if (p.y < top) continue;
        const deep = Math.min(p.y - top, this.w - Math.abs(p.x) + 2);
        if (!best || deep > best.deep) best = { deep, q };
      }
      if (!best) return null;
      const c = this.local(x, y);
      const u = clamp(c.x / this.w, -1, 1);
      const above = c.y < lerp(-this.Rh, this.rimY, DOME(u)) + 2 || Math.abs(c.x) > this.w;
      const e = 0.04;
      const sl = ((DOME(Math.min(1, Math.abs(best.q) + e)) - DOME(Math.max(0, Math.abs(best.q) - e))) * (this.rimY + this.Rh)) / (2 * e * this.w) * Math.sign(best.q);
      const l = Math.hypot(1, sl) * (above ? 1 : -1);
      const [a, b] = [Math.cos(this.ang), Math.sin(this.ang)];
      const [nx, ny] = [sl / l, -1 / l];
      return { nx: nx * a - ny * b, ny: nx * b + ny * a, deep: best.deep * this.scale, above };
    }
    /** 눈덩이에 맞아 휘청인다. 우산은 다치지 않는다 */
    knock(nx, ny, pow) {
      this.va -= nx * Math.min(5, pow * 3.4);
      if (this.mode !== 'held') {
        this.x -= nx * Math.min(12, pow * 7);
        this.y -= ny * Math.min(9, pow * 5);
      }
    }

    step(dt) {
      const { st } = this;
      const t = this.target();
      const k = ease(dt, this.mode === 'held' ? 26 : 8.5);
      const px = this.x;
      const py = this.y;
      this.x += (t.x - this.x) * k;
      this.y += (t.y - this.y) * k;
      this.mx = this.x - px;
      this.my = this.y - py;
      const vx = (this.x - px) / dt;
      const vy = (this.y - py) / dt;
      const jerk = Math.hypot(vx - (this.vx || 0), vy - (this.vy || 0));
      this.vx = vx;
      this.vy = vy;
      this.va += ((t.a - this.ang) * 95 - this.va * 11) * dt;
      this.ang += this.va * dt;
      this.fit += ((this.mode === 'up' ? this.fitUp : 1) - this.fit) * ease(dt, 9);
      this.vo += (((this.mode === 'dock' ? 0 : 1) - this.open) * 190 - this.vo * 15) * dt;
      this.open = clamp(this.open + this.vo * dt, 0, 1.14);
      this.prep();
      if (this.mode === 'held' && jerk > 260) this.shake(0.35); // 세게 흔들면 털린다
      this.wet = Math.max(0, this.wet - dt * 0.05);

      // 지붕을 타고 흐르는 빗물
      for (let i = this.runs.length - 1; i >= 0; i--) {
        const r = this.runs[i];
        r.v += dt * 2.6;
        r.t += Math.sign(r.t || 1) * r.v * dt;
        if (Math.abs(r.t) < 1 && this.open > 0.5) continue;
        if (this.open > 0.5) {
          const q = this.world(Math.sign(r.t) * this.w * 0.985, this.rimY);
          st.water.drip(q.x, q.y + 2, rand(1.5, 2.3), 30, this.vx * 0.2);
        }
        this.runs.splice(i, 1);
      }
      this.slide(dt);
    }
    /** 지붕의 눈은 가장자리로 갈수록 가팔라 견디지 못하고 미끄러진다 */
    slide(dt) {
      const { load } = this;
      if (this.open < 0.5) {
        if (load[MID] > 0.2) this.shake(1);
        return;
      }
      const tilt = Math.sin(this.ang) * 14;
      const snow = this.st.snow;
      const add = snow && !snow.rest && this.mode !== 'held' ? (snow.slush ? 0.3 * (snow.thaw?.cold ?? 0) : 0.16 + snow.level * 0.36) * dt : 0;
      for (let i = 0; i < CELLS; i++) {
        const u = (i - MID) / MID;
        const most = Math.max(0.6, 15 * (1 - Math.abs(u) ** 2.4) + 1.6 + tilt * u);
        if (add && load[i] < most) load[i] += add * (1 - Math.abs(u) ** 3) * (0.7 + 0.6 * noise(i * 0.22));
        const over = load[i] - most;
        if (over <= 0) continue;
        const move = Math.min(load[i], over * dt * 10);
        load[i] -= move;
        const j = i + (u >= 0 ? 1 : -1);
        if (j < 0 || j >= CELLS) this.edge = (this.edge || 0) + move * Math.sign(u || 1);
        else load[j] += move;
        if (Math.abs(this.edge || 0) > 14) {
          const q = this.world(Math.sign(this.edge) * this.w * 0.97, this.rimY);
          this.st.snow?.clod(q.x, q.y - 2, Math.sign(this.edge) * 12, 20, 40, true);
          this.edge = 0;
        }
      }
      // 파인 자리는 천천히 고르게 메워진다
      let prev = load[0];
      for (let i = 1; i < CELLS - 1; i++) {
        const v = load[i];
        load[i] += Math.min(0.2, dt * 2.4) * (prev + load[i + 1] - 2 * v);
        prev = v;
      }
    }
    /** 빗방울이 지붕에 맞음 */
    rain(hit, pow) {
      this.wet = Math.min(3, this.wet + 0.04 * pow);
      const c = Math.round((hit.u + 1) * MID); // 지붕에 남은 눈은 비에 녹는다
      for (let i = Math.max(0, c - 3); i <= Math.min(CELLS - 1, c + 3); i++) this.load[i] = Math.max(0, this.load[i] - 0.14 * pow);
      if (Math.random() < 0.42) this.st.water.spray(hit.x, hit.y - 1, 1 + ((rand() * 1.6) | 0), 0.5, hit.u * 40);
      if (Math.random() < 0.34 && this.runs.length < 26) this.runs.push({ t: hit.u || 0.02, v: 0.25 });
    }
    /** 눈송이가 지붕에 앉음 */
    snow(hit, thick) {
      const c = Math.round((hit.u + 1) * MID);
      for (let j = -5; j <= 5; j++) if (c + j >= 0 && c + j < CELLS) this.load[c + j] += thick * 0.75 * (1 - Math.abs(j) / 6);
    }
    shake(part = 1) {
      const { load, st } = this;
      let sum = 0;
      for (let i = 0; i < CELLS; i++) sum += load[i];
      if (part > 0.3) st.snow?.unseat(this);
      if (sum > 56 && st.snow) {
        for (let i = 0; i < CELLS; i += 12) {
          const v = load[i] * part;
          if (v < 0.7) continue;
          const u = (i / (CELLS - 1)) * 2 - 1;
          const q = this.world(u * this.w * 0.95, lerp(-this.Rh, this.rimY, DOME(u)) - 3);
          st.snow.clod(q.x, q.y, u * 90 + (this.vx || 0) * 0.3 + rand(-20, 20), rand(-30, 20), v * 14 * (this.Rw / 216), true);
        }
        for (let i = 0; i < CELLS; i++) load[i] *= 1 - part;
      }
      if (this.wet > 0.4) {
        for (const s of [-1, 1]) {
          const q = this.world(s * this.w, this.rimY);
          st.water.spray(q.x, q.y, 2 + ((this.wet * 2) | 0), 1, (this.vx || 0) * 0.25);
        }
        this.wet *= 1 - part;
      }
    }

    hit(x, y) {
      const p = this.local(x, y);
      if (this.mode === 'dock' || this.open < 0.5) return Math.abs(p.x) < 13 && p.y > -this.Rh - 12 && p.y < this.stick + 14 ? { cursor: 'grab', firm: true } : null;
      const { st } = this;
      if (this.mode === 'up' && y > 3 && y < st.H) return null; // 검색창 자체의 클릭은 막지 않는다
      if (st.still && y > -3 && y < st.H + 3 && x > 0 && x < st.W) return null;
      if (st.snow?.hit(x, y)?.roof) return null; // 지붕에 쌓인 눈과 눈덩이는 우산보다 먼저 잡힌다
      const w = this.w;
      const inRoof = Math.abs(p.x) < w && p.y > lerp(-this.Rh, this.rimY, DOME(p.x / w)) - 5 && p.y < this.rimY + 5;
      const onStick = Math.abs(p.x) < 8 && p.y > -this.Rh && p.y < this.stick + 10;
      return inRoof || onStick ? { cursor: 'grab', firm: true } : null;
    }
    grab() {
      const { st } = this;
      if (this.mode === 'dock') {
        this.gx = 0;
        this.gy = -this.stick * 0.6;
      } else {
        this.gx = this.x - st.ptr.x;
        this.gy = this.y - st.ptr.y;
      }
      this.was = this.mode;
      this.home = null;
      this.mode = 'held';
    }
    /** 접힌 우산을 누르면 펴지고, 펴진 우산을 누르면 접힌다. 다시 펴면 마지막으로 놓았던 곳에 펴진다 */
    click() {
      const st0 = this.st;
      if (this.was === 'dock') {
        if (this.spot && !(st0.still && this.spot.mode === 'up')) Object.assign(this, this.spot);
        else if (st0.still) {
          const { l, r, t, b } = st0.view;
          const q = this.beside();
          Object.assign(this, { mode: 'free', fx: lerp(l, r, q.fx), fy: lerp(t, b, q.fy) });
        } else {
          this.mode = 'up';
          this.at = 0.5;
          this.dy = null;
        }
      } else {
        this.mode = this.was;
        this.keep();
        this.mode = 'dock';
        this.dock = null;
        this.shake();
      }
      return true;
    }
    keep() {
      const { mode, at, dy, fx, fy } = this;
      this.spot = mode === 'free' ? { mode, fx, fy } : { mode, at, dy };
    }
    /** 놓은 자리에 그대로 선다. 접어 두던 자리로 가져가면 접힌다 */
    release() {
      const { st } = this;
      this.dock = null;
      const d = this.findDock();
      this.dock = d;
      if (Math.hypot(this.x - d.x, this.y + this.stick * 0.6 - d.y) < 42) {
        this.mode = 'dock';
        return;
      }
      const t = this.target(); // 손이 있던 자리. 아직 따라오는 중이어도 거기에 놓는다
      const over = !st.still && t.x > -this.Rw * 0.6 && t.x < st.W + this.Rw * 0.6 && t.y < 30 && t.y > -this.Rh - 190;
      if (over) {
        this.mode = 'up';
        this.at = t.x / st.W;
        this.dy = t.y;
      } else {
        this.mode = 'free';
        this.fx = t.x;
        this.fy = t.y;
      }
      this.keep();
    }
    shift(dx, dy) {
      for (const q of [this, this.spot])
        if (q && q.fx !== undefined) {
          q.fx += dx;
          q.fy += dy;
        }
      if (this.mode === 'free' || this.mode === 'held') {
        this.x += dx;
        this.y += dy;
      }
    }
    twice() {
      this.tint = (this.tint + 1) % COLORS.length;
    }
    wheel(_, dy) {
      this.size = clamp(this.size - Math.sign(dy) * 0.08, 0.6, 1.8);
      this.layout();
      return true;
    }
    save() {
      const v = this.st.view;
      const free = this.mode === 'free';
      const load = Array.from({ length: 41 }, (_, i) => +this.load[i * 3].toFixed(1));
      if (this.home) return { ...this.home, tint: this.tint, size: this.size, load };
      return {
        mode: this.mode === 'held' ? 'dock' : this.mode,
        at: this.at,
        dy: this.dy,
        spot: this.spot && (this.spot.mode === 'free' ? { mode: 'free', u: (this.spot.fx - v.l) / (v.r - v.l), v: (this.spot.fy - v.t) / (v.b - v.t) } : this.spot),
        size: this.size,
        tint: this.tint,
        fx: free ? (this.fx - v.l) / (v.r - v.l) : undefined,
        fy: free ? (this.fy - v.t) / (v.b - v.t) : undefined,
        load,
      };
    }

    front(c) {
      this.draw(c, 'stick');
      this.draw(c, 'roof');
    }
    draw(c, part) {
      const { st } = this;
      const color = COLORS[this.tint % COLORS.length];
      c.save();
      if (part === 'stick' && this.mode === 'up') {
        c.beginPath(); // 씌운 상태에서는 대가 검색창 뒤로 들어간다
        c.rect(st.view.l, st.view.t, st.view.r - st.view.l, st.view.b - st.view.t);
        st.trace(c);
        c.clip('evenodd');
      }
      c.translate(this.x, this.y);
      c.rotate(this.ang);
      c.scale(this.scale, this.scale);
      const ya = -this.Rh;
      const yb = this.rimY;
      const w = this.w;
      if (part === 'stick') {
        c.lineCap = 'round';
        c.strokeStyle = st.outDark ? '#d8d5cc' : '#3d3d3a';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(0, ya - 5);
        c.lineTo(0, this.stick);
        c.arc(-6, this.stick, 6, 0, Math.PI * 0.95);
        c.stroke();
        c.restore();
        return;
      }
      const n = 6;
      const X = (k) => w * Math.sin(lerp(-Math.PI / 2, Math.PI / 2, k / n));
      const rib = (x, back) =>
        back ? c.bezierCurveTo(x * 0.93, lerp(ya, yb, 0.46), x * 0.52, ya, 0, ya) : c.bezierCurveTo(x * 0.52, ya, x * 0.93, lerp(ya, yb, 0.46), x, yb);
      const scallop = clamp(w * 0.055, 0, 12);
      if (this.open > 0.4) {
        c.fillStyle = color; // 안쪽 면
        c.beginPath();
        c.ellipse(0, yb - scallop * 0.5, w * 0.96, Math.max(1, scallop * 0.55), 0, 0, TAU);
        c.fill();
        c.fillStyle = 'rgba(20,18,14,.42)';
        c.fill();
      }
      // 살마다 면을 나눠 명암만 단계적으로 준다 (외곽선 없음)
      for (let k = 0; k < n; k++) {
        const x0 = X(k);
        const x1 = X(k + 1);
        c.beginPath();
        c.moveTo(0, ya);
        rib(x0);
        c.quadraticCurveTo((x0 + x1) / 2, yb - scallop, x1, yb);
        rib(x1, true);
        c.fillStyle = color;
        c.fill();
        c.strokeStyle = color; // 면 사이 틈 메움
        c.lineWidth = 0.6;
        c.stroke();
        const tone = [0.16, 0.1, 0.03, -0.03, -0.1, -0.18][k];
        c.fillStyle = tone > 0 ? `rgba(255,255,255,${tone})` : `rgba(24,16,6,${-tone})`;
        c.fill();
      }
      if (this.open < 0.4) {
        c.fillStyle = 'rgba(24,16,6,.28)';
        c.fillRect(-w * 0.62, lerp(ya, yb, 0.62), w * 1.24, 2);
      }
      this.blanket(c, w, ya, yb);
      c.restore();

      const bead = N.dropSprite(st.outDark);
      for (const r of this.runs) {
        const q = this.world(r.t * w, lerp(ya, yb, DOME(r.t)) - 0.6);
        c.drawImage(bead, q.x - 1.9, q.y - 1.9, 3.8, 3.8);
      }
    }
    /** 지붕을 덮은 눈 */
    blanket(c, w, ya, yb) {
      const { load, st } = this;
      let most = 0;
      for (let i = 0; i < CELLS; i++) most = Math.max(most, load[i]);
      if (most < 0.5 || this.open < 0.5) return;
      const pal = N.snowTone(st.outDark);
      const P = (i, k) => {
        const u = ((i / (CELLS - 1)) * 2 - 1) * 0.985;
        const y = lerp(ya, yb, DOME(u));
        const du = 0.03;
        const sl = ((DOME(Math.min(1, Math.abs(u) + du)) - DOME(Math.max(0, Math.abs(u) - du))) * (yb - ya)) / (2 * du * w);
        const l = Math.hypot(1, sl);
        const v = k * (load[i] + noise(i * 0.42) * Math.min(1.2, load[i] * 0.3));
        return [u * w + ((Math.sign(u) * sl) / l) * v, y - v / l];
      };
      c.beginPath();
      const a = P(0, 0);
      c.moveTo(a[0], a[1]);
      let [px, py] = P(0, 1);
      c.lineTo(px, py);
      for (let i = 1; i < CELLS; i++) {
        const [x, y] = P(i, 1);
        c.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
        px = x;
        py = y;
      }
      c.lineTo(px, py);
      for (let i = CELLS - 1; i >= 0; i--) {
        const [x, y] = P(i, 0);
        c.lineTo(x, y);
      }
      c.closePath();
      const g = c.createLinearGradient(-w, ya, w, yb);
      g.addColorStop(0, pal.top);
      g.addColorStop(0.55, pal.top);
      g.addColorStop(1, pal.low);
      c.fillStyle = g;
      c.fill();
      c.strokeStyle = pal.edge;
      c.lineWidth = 0.8;
      c.stroke();
    }
  }

  N.Umbrella = Umbrella;
})();

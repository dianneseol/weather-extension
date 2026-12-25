/* 날씨 검색창 엔진 — 화면 모서리부터 끼는 것: 김(안개·박무), 모래(황사), 성에(한파)
 *
 * 화면을 작은 칸으로 나눠 칸마다 '낀 정도'(0~1)를 들고 있습니다. 모서리에서 시작해 천천히 안쪽으로 번지고,
 * 가운데의 로고와 검색창 둘레는 비워 둡니다. 쓸어 낸 자리는 둘레에서부터 서서히 다시 낍니다.
 *
 * 그림은 64px 조각으로 나눠, 달라진 조각만 다시 그립니다.
 * 가만히 있을 때는 거의 일하지 않고, 쓸면 그 조각만 같은 프레임에 바로 바뀝니다.
 */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N || N.Glass) return;
  const { TAU, clamp, lerp, rand, pick, ease, noise, sprite } = N.u;

  const TS = 64; // 한 조각의 크기 (그림판 화소)
  const TN = 512; // 무늬 한 장의 크기

  /* ── 이어 붙일 수 있는 무늬 ──────────────────── */
  const memo = {};
  /** 구름 같은 얼룩 (0~255). 반 크기로 셈한 뒤 두 배로 늘려 빠르게 만든다 */
  const cloudTile = () => {
    if (memo.cloud) return memo.cloud;
    const H = TN / 2;
    const half = new Float32Array(H * H);
    for (const [cells, amp] of [
      [4, 0.5],
      [9, 0.27],
      [21, 0.15],
      [52, 0.08],
    ]) {
      const g = Float32Array.from({ length: cells * cells }, () => Math.random());
      const at = new Int32Array(H);
      const to = new Int32Array(H);
      const w = new Float32Array(H);
      for (let i = 0; i < H; i++) {
        const f = (i / H) * cells;
        at[i] = f | 0;
        to[i] = (at[i] + 1) % cells;
        const t = f - at[i];
        w[i] = t * t * (3 - 2 * t);
      }
      for (let y = 0; y < H; y++) {
        const a = at[y] * cells;
        const b = to[y] * cells;
        const wy = w[y];
        for (let x = 0; x < H; x++) {
          const p = g[a + at[x]] + (g[a + to[x]] - g[a + at[x]]) * w[x];
          const q = g[b + at[x]] + (g[b + to[x]] - g[b + at[x]]) * w[x];
          half[y * H + x] += amp * (p + (q - p) * wy);
        }
      }
    }
    const out = new Uint8Array(TN * TN);
    for (let y = 0; y < TN; y++) {
      const a = (y >> 1) * H;
      const b = y & 1 ? (((y >> 1) + 1) % H) * H : a;
      for (let x = 0; x < TN; x++) {
        const i = x >> 1;
        const j = x & 1 ? (i + 1) % H : i;
        const v = ((half[a + i] + half[a + j] + half[b + i] + half[b + j]) / 4 - 0.5) * 1.9 + 0.5;
        out[y * TN + x] = v <= 0 ? 0 : v >= 1 ? 255 : v * 255;
      }
    }
    return (memo.cloud = out);
  };
  /** 유리에 맺힌 잔 물방울. 위쪽 바이트: 보이기 시작하는 정도, 아래쪽 바이트: 명암(128이 가운데) */
  const dewTile = () => {
    if (memo.dew) return memo.dew;
    const out = new Uint16Array(TN * TN);
    for (let i = 0; i < 3400; i++) {
      const r = 0.7 + Math.random() ** 3.2 * 2.3;
      const cx = Math.random() * TN;
      const cy = Math.random() * TN;
      const th = 60 + ((Math.random() * 185) | 0);
      for (let y = Math.floor(-r); y <= r + 1; y++)
        for (let x = Math.floor(-r); x <= r + 1; x++) {
          const dx = (Math.floor(cx) + x - cx) / r;
          const dy = (Math.floor(cy) + y - cy) / r;
          const q = dx * dx + dy * dy;
          if (q > 1.15) continue;
          // 물방울은 위가 어둡고 아래가 밝다 (거꾸로 맺힌 하늘)
          const light = clamp(128 + (dy * 0.75 + dx * 0.35) * 92 - (q > 0.72 ? 34 : 0), 1, 255) | 0;
          const k = (((Math.floor(cy) + y + TN) % TN) * TN + ((Math.floor(cx) + x + TN) % TN)) | 0;
          out[k] = (th << 8) | light;
        }
    }
    return (memo.dew = out);
  };
  /** 모래알. 위쪽 바이트: 보이기 시작하는 정도, 아래쪽 바이트: 밝기 */
  const grainTile = () => {
    if (memo.grain) return memo.grain;
    const out = new Uint16Array(TN * TN);
    const M = TN - 1;
    for (let i = 0; i < 64000; i++) {
      const r = (Math.random() * TN * TN) | 0;
      const x = r & M;
      const y = r >> 9;
      const u = Math.random();
      const th = 6 + ((Math.sqrt(u) * 0.8 + u * 0.2) * 246) | 0; // 옅은 곳에는 듬성듬성, 짙은 곳에는 빽빽하게
      const tone = 90 + ((Math.random() * 160) | 0);
      const big = Math.random();
      const n = big > 0.72 ? 4 : big > 0.55 ? 2 : 1; // 한 알의 화소 수
      for (let k = 0; k < n; k++) {
        const q = (((y + (k >> 1)) & M) << 9) | ((x + (k & 1)) & M);
        if (!out[q] || out[q] >> 8 > th) out[q] = (th << 8) | (tone - k * 16);
      }
    }
    return (memo.grain = out);
  };

  /* ── 성에 한 갈래: 줄기에서 곁가지가 60도로 갈라진다 ──
   * 빨강: 돋아나는 차례(0 먼저 ~ 255 돋지 않음), 초록: 흐린 정도. 잎 모양 안쪽은 불투명해서 뒤의 갈래를 가린다 */
  const FERN = { w: 400, h: 230 };
  const FERNS = 8;
  const fern = (n) => {
      const s = document.createElement('canvas');
      s.width = FERN.w;
      s.height = FERN.h;
      const c = s.getContext('2d', { willReadFrequently: true });
      c.lineCap = 'round';
      const L = FERN.w - 16;
      const bend = rand(0.12, 0.62) * (n % 2 ? 1 : -1);
      const Y = (x) => FERN.h / 2 + (Math.sin((x / L) * 1.9) - (x / L) * 0.5) * bend * 62;
      const tip = (x) => (Y(x + 2) - Y(x - 2)) / 4;
      const width = (f) => (1 - f) ** 0.7 * clamp(f * 6, 0, 1) ** 0.7;
      const edge = rand(66, 88);
      // 잎의 자리
      c.fillStyle = 'rgb(255,255,0)';
      c.beginPath();
      c.moveTo(0, Y(0) - 7);
      for (let x = 0; x <= L; x += 8) c.lineTo(x + width(x / L) * edge * 0.42, Y(x) - width(x / L) * edge * 0.86 - 3);
      c.lineTo(L + 8, Y(L));
      for (let x = L; x >= 0; x -= 8) c.lineTo(x + width(x / L) * edge * 0.42, Y(x) + width(x / L) * edge * 0.86 + 3);
      c.lineTo(0, Y(0) + 7);
      c.fill();
      c.globalCompositeOperation = 'darken';
      const line = (x0, y0, x1, y1, t, weak, w) => {
        c.strokeStyle = `rgb(${(clamp(t, 0, 1) * 255) | 0},${(clamp(weak, 0, 1) * 255) | 0},0)`;
        c.lineWidth = w;
        c.beginPath();
        c.moveTo(x0, y0);
        c.lineTo(x1, y1);
        c.stroke();
      };
      for (let x = 1; x < L; x += 6) line(x, Y(x), x + 6, Y(x + 6), 0.03 + (x / L) * 0.16, 0.05, lerp(1.9, 0.7, x / L));
      const gap = rand(8, 11);
      for (const side of [-1, 1])
        for (let x = 7 + (side > 0 ? gap / 2 : 0); x < L - 6; x += rand(gap * 0.86, gap * 1.16)) {
          const f = x / L;
          const len = width(f) * edge * rand(0.8, 1.04);
          if (len < 4) continue;
          const a = Math.atan(tip(x)) + side * rand(0.98, 1.1);
          const curl = -side * 0.0032; // 곁가지는 줄기 끝 쪽으로 살짝 휜다
          let px = x;
          let py = Y(x);
          let q = a;
          for (let k = 0; k < len; k += 6) {
            const st = Math.min(6, len - k);
            const nx = px + Math.cos(q) * st;
            const ny = py + Math.sin(q) * st;
            const u = k / len;
            line(px, py, nx, ny, 0.13 + 0.2 * f + u * 0.2, 0.24 + 0.2 * u, lerp(1, 0.5, u));
            if (k > 5 && k < len - 4) {
              const m = (len - k) * rand(0.2, 0.36);
              for (const z of [-1, 1]) line(px, py, px + Math.cos(q + z * 1.02) * m, py + Math.sin(q + z * 1.02) * m, 0.36 + 0.2 * u + 0.1 * f, 0.55, 0.6);
            }
            px = nx;
            py = ny;
            q += curl * st;
          }
        }
      return s;
  };

  /* 종류마다 다른 성질. slow: 번지는 데 걸리는 시간, heal: 쓸어 낸 자리가 다시 끼는 빠르기 */
  const KINDS = {
    fog: { slow: 22, head: 20, heal: 0.34, reach: [0.23, 0.27], low: 0.22 },
    dust: { slow: 44, head: 23, heal: 0.1, reach: [0.2, 0.26], low: 0.42 },
    frost: { slow: 38, head: 20, heal: 0.15, reach: [0.17, 0.25], low: 0.3 },
  };

  class Glass {
    name = 'glass';
    constructor(st, kind, wx, saved) {
      this.st = st;
      this.kind = kind;
      this.k = KINDS[kind];
      this.level = clamp(wx.level ?? 0.7, 0.2, 1);
      this.wind = clamp(wx.windX || 0, -1, 1);
      this.age = saved?.kind === kind ? saved.age + Math.min(600, st.away || 0) : 0;
      this.ph = 0;
      this.water = 0;
      this.runs = []; // 닦은 자리에서 흘러내리는 물줄기
      this.bits = []; // 떨어지는 모래알, 성에 가루
      this.cv = document.createElement('canvas');
      this.cv.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;';
      this.c = this.cv.getContext('2d');
      st.under.append(this.cv);
      this.theme();
      this.layout();
    }
    leave() {
      this.cv.remove();
    }
    shift(dx, dy) {
      N.slide(this.bits, dx, dy);
    }
    theme() {
      const dark = this.st.outDark;
      this.ink = {
        fog: dark ? { rgb: [146, 156, 168], a: 0.62, dew: 0.3 } : { rgb: [205, 215, 225], a: 0.86, dew: 0.42 },
        dust: dark ? { rgb: [138, 112, 70], a: 0.5, lo: [96, 74, 42], hi: [206, 172, 116] } : { rgb: [222, 190, 132], a: 0.62, lo: [150, 110, 58], hi: [240, 214, 162] },
        frost: dark ? { rgb: [120, 146, 172], a: 0.42, line: [222, 236, 250], la: 0.82 } : { rgb: [214, 229, 243], a: 0.82, line: [138, 176, 212], la: 0.92 },
      }[this.kind];
      if (this.hot) this.hot.fill(1);
    }
    layout() {
      const { st } = this;
      const { vw, vh } = st;
      // 스크롤로 검색창이 조금 움직인 것으로는 다시 만들지 않는다
      const key = `${Math.round(vw)}x${Math.round(vh)}|` + (st.busy ? Math.round(st.W / 40) : `${Math.round(st.rect.left / 8)},${Math.round(st.rect.top / 8)},${Math.round(st.W / 8)}`);
      if (key === this.key) return;
      this.key = key;
      const old = this.d && { d: this.d, gw: this.gw, gh: this.gh };
      // 그림판 해상도: 화면 화소에 맞추되 상한을 둔다
      const z = (this.z = Math.min(window.devicePixelRatio || 1, 1.5, Math.max(0.75, Math.sqrt(2.5e6 / (vw * vh)))));
      this.w = this.cv.width = Math.max(1, Math.round(vw * z));
      this.h = this.cv.height = Math.max(1, Math.round(vh * z));
      this.cv.style.width = vw + 'px';
      this.cv.style.height = vh + 'px';
      const CELL = (this.cell = Math.max(5, Math.sqrt((vw * vh) / 9e4)));
      const gw = (this.gw = Math.ceil(vw / CELL) + 2);
      const gh = (this.gh = Math.ceil(vh / CELL) + 2);
      this.d = new Float32Array(gw * gh);
      this.q = new Float32Array(gw * gh); // 모서리에 가까운 정도
      this.lim = new Float32Array(gw * gh).fill(1); // 그 칸에 낄 수 있는 한도
      this.spare();
      const { k, wind } = this;
      const lean = st.busy ? 0.62 : 1; // 글이 많은 페이지에서는 좁고 옅게
      const R = [vw * k.reach[0] * lean, vh * k.reach[1] * lean];
      const box = st.rect;
      // 2차원 얼룩: 성긴 격자에 뽑아 둔 값 사이를 부드럽게 잇는다
      const patch = (size) => {
        const n = Math.ceil(vw / size) + 2;
        const g = Float32Array.from({ length: n * (Math.ceil(vh / size) + 2) }, () => Math.random());
        const axis = (len) => {
          const at = new Int32Array(len);
          const w = new Float32Array(len);
          for (let i = 0; i < len; i++) {
            const f = (i * CELL) / size;
            at[i] = f | 0;
            const t = f - at[i];
            w[i] = t * t * (3 - 2 * t);
          }
          return [at, w];
        };
        const [xa, xw] = axis(gw);
        const [ya, yw] = axis(gh);
        return (i, j) => {
          const o = ya[j] * n + xa[i];
          const p = g[o] + (g[o + 1] - g[o]) * xw[i];
          const q = g[o + n] + (g[o + n + 1] - g[o + n]) * xw[i];
          return p + (q - p) * yw[j] - 0.5;
        };
      };
      const [wide, mid, fine] = [patch(210), patch(86), patch(34)];
      // 가로·세로로 모서리에 가까운 정도. 바람 받는 쪽과 아래쪽이 넓다
      const P = 1.35;
      const near = (len, f) => Float32Array.from({ length: len }, (_, i) => Math.max(0, 1 - f(i * CELL)) ** P);
      const px = near(gw, (x) => Math.min(x / (R[0] * (1 + wind * 0.5)), (vw - x) / (R[0] * (1 - wind * 0.5))));
      const py = near(gh, (y) => Math.min(y / (R[1] * (1 - k.low)), (vh - y) / (R[1] * (1 + k.low))));
      for (let j = 0; j < gh; j++) {
        const y = j * CELL;
        const dy = Math.max(0, box.top - 150 - y, y - box.bottom - 86);
        for (let i = 0; i < gw; i++) {
          const both = px[i] + py[j];
          if (both <= 0) {
            this.q[j * gw + i] = -1;
            continue;
          }
          // 로고와 검색창, 그 아래 버튼 둘레는 비워 둔다
          const x = i * CELL;
          const dx = Math.max(0, box.left - 50 - x, x - box.right - 50);
          const open = Math.min(1, Math.sqrt(dx * dx + dy * dy) / 150);
          this.q[j * gw + i] = (both ** (1 / P) + wide(i, j) * 0.46 + mid(i, j) * 0.24 + fine(i, j) * 0.1) * open - (1 - open) * 0.6;
        }
      }
      if (old) {
        for (let j = 0; j < gh; j++)
          for (let i = 0; i < gw; i++) this.d[j * gw + i] = old.d[Math.min(old.gh - 1, Math.round((j / gh) * old.gh)) * old.gw + Math.min(old.gw - 1, Math.round((i / gw) * old.gw))];
      } else this.settle();
      // 화소 → 칸 대응표
      const map = (n) => {
        const at = new Int32Array(n);
        const f = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const p = i / z / CELL;
          at[i] = Math.min((n === this.w ? gw : gh) - 2, p | 0);
          f[i] = p - at[i];
        }
        return [at, f];
      };
      [this.xi, this.xf] = map(this.w);
      [this.yi, this.yf] = map(this.h);
      this.tw = Math.ceil(this.w / TS);
      this.th = Math.ceil(this.h / TS);
      this.hot = new Float32Array(this.tw * this.th).fill(1); // 다시 그려야 할 정도 (1 이상이면 급함)
      this.bare = new Uint8Array(this.tw * this.th).fill(1);
      this.scan = 0;
      this.img = this.c.createImageData(TS, TS);
      this.px = new Uint32Array(this.img.data.buffer);
      if (this.kind === 'frost') this.crystal();
    }
    /** 페이지의 링크와 버튼은 계속 읽히도록 그 둘레에는 옅게만 끼게 한다 */
    spare() {
      const { gw, gh, cell: C, lim } = this;
      const { vw, vh, box } = this.st;
      lim.fill(1);
      let n = 0;
      for (const e of document.querySelectorAll('a, button, [role="button"], input, select')) {
        const r = e.getBoundingClientRect();
        if (r.width < 6 || r.height < 6 || r.width > vw * 0.4 || r.height > 140 || r.right < 0 || r.bottom < 0 || r.left > vw || r.top > vh || box.contains(e)) continue;
        if (++n > 90) break;
        const pad = 58;
        for (let j = Math.max(0, Math.floor((r.top - pad) / C)); j <= Math.min(gh - 1, Math.ceil((r.bottom + pad) / C)); j++)
          for (let i = Math.max(0, Math.floor((r.left - pad) / C)); i <= Math.min(gw - 1, Math.ceil((r.right + pad) / C)); i++) {
            const m = Math.hypot(Math.max(0, r.left - i * C, i * C - r.right), Math.max(0, r.top - j * C, j * C - r.bottom)) / pad;
            const u = clamp(m, 0, 1);
            const v = lerp(0.36, 1, u * u * (3 - 2 * u));
            if (v < lim[j * gw + i]) lim[j * gw + i] = v;
          }
      }
    }
    /** 지금 나이에 맞는 번진 정도 */
    get spread() {
      const { slow, head } = this.k;
      return lerp(0.6, 1, this.level) * (this.st.busy ? 0.84 : 1) * (1 - Math.exp(-(this.age + head) / slow));
    }
    want(q, from) {
      const v = (q - from) / 0.72;
      return v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v);
    }
    settle() {
      const from = lerp(1.5, -0.02, this.spread);
      for (let i = 0; i < this.d.length; i++) this.d[i] = this.want(this.q[i], from) * this.lim[i];
    }

    /* 성에 무늬: 모서리를 따라 갈래를 심는다. 한꺼번에 하지 않고 조금씩 나눠 그린다 */
    crystal() {
      const { w, h, z, st } = this;
      const cv = (this.map ??= document.createElement('canvas'));
      cv.width = w;
      cv.height = h;
      this.mc = cv.getContext('2d', { willReadFrequently: true });
      this.mc.clearRect(0, 0, w, h);
      this.mc.globalCompositeOperation = 'destination-over'; // 먼저 심은 갈래가 앞에 온다
      const { vw, vh } = st;
      const list = [];
      const size = clamp(Math.min(vw, vh) / 800, 0.7, 1.3);
      for (const [cx, cy, a0] of [
        [0, vh, -Math.PI / 2],
        [vw, vh, Math.PI],
        [0, 0, 0],
        [vw, 0, Math.PI / 2],
      ]) {
        const n = 8;
        for (let i = 0; i < n; i++) {
          const f = (i + rand(0.2, 0.8)) / n;
          const a = a0 + (f * Math.PI) / 2;
          const off = rand(0, 74) * size;
          // 뿌리는 구석에서 조금씩 벌어진 가장자리에 둔다
          const along = f < 0.5 ? a0 : a0 + Math.PI / 2;
          list.push({ x: cx + Math.cos(along) * off * Math.abs(f - 0.5) * 3, y: cy + Math.sin(along) * off * Math.abs(f - 0.5) * 3, a: a + rand(-0.08, 0.08), len: lerp(0.72, 1.22, 1 - Math.abs(f - 0.5) * 2) * rand(0.86, 1.12) * size, wide: rand(0.8, 1.05) * size, rank: 1 + Math.random() });
        }
      }
      const run = (len, at) => {
        for (let s = 90 * size; s < len - 90 * size; s += rand(38, 76) * size) list.push({ ...at(s), len: rand(0.24, 0.52) * size, wide: rand(0.46, 0.72) * size, rank: Math.random() * 1.4 });
      };
      run(vw, (s) => ({ x: s, y: vh, a: -Math.PI / 2 + rand(-0.45, 0.45) }));
      run(vw, (s) => ({ x: s, y: 0, a: Math.PI / 2 + rand(-0.45, 0.45) }));
      run(vh, (s) => ({ x: 0, y: s, a: rand(-0.45, 0.45) }));
      run(vh, (s) => ({ x: vw, y: s, a: Math.PI + rand(-0.45, 0.45) }));
      this.seeds = list.sort((a, b) => a.rank - b.rank); // 뒤에서부터 꺼내므로 구석의 큰 갈래가 먼저다
    }
    plant(ms) {
      const until = performance.now() + ms;
      const { mc: c, z } = this;
      // 갈래 무늬는 한 프레임에 하나씩 만들어 화면이 멈칫하지 않게 한다
      const all = (memo.ferns ??= []);
      if (all.length < FERNS) all.push(fern(all.length));
      if (all.length < 3) return;
      while (this.seeds.length && performance.now() < until) {
        const s = this.seeds.pop();
        const kx = s.len * z;
        const ky = s.wide * z;
        c.setTransform(kx * Math.cos(s.a), kx * Math.sin(s.a), -ky * Math.sin(s.a), ky * Math.cos(s.a), s.x * z, s.y * z);
        c.drawImage(pick(all), -4, -FERN.h / 2);
        const r = Math.max(FERN.w * kx, FERN.h * ky) / z;
        this.touch(s.x - r, s.y - r, s.x + r, s.y + r, 0.5);
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
    }

    /** 화면 좌표의 네모를 다시 그리도록 표시 */
    touch(x0, y0, x1, y1, hot = 1) {
      const { z, tw, th } = this;
      const a = clamp(Math.floor((x0 * z) / TS), 0, tw - 1);
      const b = clamp(Math.floor((x1 * z) / TS), 0, tw - 1);
      const c = clamp(Math.floor((y0 * z) / TS), 0, th - 1);
      const d = clamp(Math.floor((y1 * z) / TS), 0, th - 1);
      for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) this.hot[j * tw + i] = Math.max(hot, this.hot[j * tw + i]);
    }
    /** 길 한 토막을 따라 닦아 낸 양을 돌려준다 (화면 좌표) */
    rub(x0, y0, x1, y1, R, power) {
      const { d, gw, gh, cell: C } = this;
      const a = clamp(Math.floor((Math.min(x0, x1) - R) / C), 0, gw - 1);
      const b = clamp(Math.ceil((Math.max(x0, x1) + R) / C), 0, gw - 1);
      const c = clamp(Math.floor((Math.min(y0, y1) - R) / C), 0, gh - 1);
      const e = clamp(Math.ceil((Math.max(y0, y1) + R) / C), 0, gh - 1);
      const dx = x1 - x0;
      const dy = y1 - y0;
      const l = dx * dx + dy * dy || 1;
      const soft = Math.max(C * 2.1, R * 0.42);
      let sum = 0;
      for (let j = c; j <= e; j++)
        for (let i = a; i <= b; i++) {
          const q = j * gw + i;
          if (d[q] < 0.004) continue;
          const px = i * C;
          const py = j * C;
          const t = clamp(((px - x0) * dx + (py - y0) * dy) / l, 0, 1);
          const m = Math.hypot(x0 + dx * t - px, y0 + dy * t - py);
          if (m > R) continue;
          const f = Math.min(1, (R - m) / soft);
          const v = d[q] * f * f * (3 - 2 * f) * power;
          d[q] -= v;
          sum += v;
        }
      if (sum > 0.01) this.touch(x0 < x1 ? x0 - R : x1 - R, y0 < y1 ? y0 - R : y1 - R, (x0 > x1 ? x0 : x1) + R, (y0 > y1 ? y0 : y1) + R, 2);
      return sum * C * C;
    }
    sweep(s) {
      const { left, top } = this.st.rect;
      const x0 = s.x0 + left;
      const y0 = s.y0 + top;
      const x1 = s.x1 + left;
      const y1 = s.y1 + top;
      const v = Math.hypot(s.vx, s.vy);
      if (this.kind === 'fog') {
        // 천천히 그으면 손가락, 빠르게 쓸면 손바닥
        const R = lerp(15, 36, clamp((v - 180) / 1100, 0, 1));
        const got = this.rub(x0, y0, x1, y1, R, 1);
        this.water = Math.min(9000, this.water + got);
        if (this.water > 1500 && Math.random() < 0.3 && this.runs.length < 26) {
          this.water -= 1500;
          this.runs.push({ x: x1 + rand(-R, R) * 0.7, y: y1 + R * 0.72, m: rand(1, 1.9), v: 0, wait: rand(0.05, 0.5), p: rand(99) });
        }
      } else if (this.kind === 'dust') {
        const R = lerp(15, 30, clamp((v - 180) / 1100, 0, 1));
        const got = this.rub(x0, y0, x1, y1, R, 0.9);
        if (got > 1) this.shove(x1, y1, s.vx, s.vy, R, got * 0.4);
        const n = got / 95 + Math.random(); // 나머지는 알갱이로 떨어져 바닥에 쌓인다
        for (let i = 1; i < n; i++) this.st.sand?.toss(s.x1 + rand(-R, R), s.y1 + rand(-R, R) * 0.7, s.vx * rand(0.05, 0.4) + rand(-24, 24), s.vy * rand(0.05, 0.3) - rand(-10, 50));
      } else {
        // 성에는 단단해서 두어 번 긁어야 벗겨진다
        const R = lerp(9, 22, clamp((v - 160) / 1100, 0, 1));
        const got = this.rub(x0, y0, x1, y1, R, 0.66);
        const n = got / 130 + Math.random();
        for (let i = 1; i < n && this.bits.length < 300; i++)
          this.bits.push({ x: s.x1 + rand(-R, R), y: s.y1 + rand(-R, R) * 0.6, vx: s.vx * rand(0.04, 0.24) + rand(-30, 30), vy: s.vy * rand(0.04, 0.2) - rand(-10, 60), r: rand(0.6, 1.7), a: rand(TAU), t: rand(0.6, 1.3) });
        this.water = Math.min(9000, this.water + got * 0.5);
        if (this.water > 2600 && Math.random() < 0.2 && this.runs.length < 12) {
          this.water -= 2600;
          this.runs.push({ x: x1 + rand(-R, R) * 0.6, y: y1 + R * 0.7, m: rand(0.9, 1.4), v: 0, wait: rand(0.2, 1), p: rand(99) });
        }
      }
    }
    /** 쓸린 모래가 손 앞과 옆에 둑처럼 쌓인다 */
    shove(x, y, vx, vy, R, vol) {
      const { d, gw, gh, cell: C } = this;
      const l = Math.hypot(vx, vy) || 1;
      const ux = vx / l;
      const uy = vy / l;
      const out = R + 11;
      const a = clamp(Math.floor((x - out) / C), 0, gw - 1);
      const b = clamp(Math.ceil((x + out) / C), 0, gw - 1);
      const c = clamp(Math.floor((y - out) / C), 0, gh - 1);
      const e = clamp(Math.ceil((y + out) / C), 0, gh - 1);
      const share = vol / (C * C * 26);
      for (let j = c; j <= e; j++)
        for (let i = a; i <= b; i++) {
          const px = i * C - x;
          const py = j * C - y;
          const m = Math.hypot(px, py);
          if (m < R * 0.9 || m > out) continue;
          const f = (px * ux + py * uy) / m;
          if (f < -0.25) continue;
          const q = j * gw + i;
          d[q] = Math.min(1.15, d[q] + share * (0.35 + f));
        }
      this.touch(x - out, y - out, x + out, y + out, 2);
    }

    /* 매 프레임 */
    frame(dt) {
      this.age += dt;
      // 뒤늦게 나타나는 메뉴까지 살피도록 몇 번 더 확인한다
      if ((this.look = (this.look ?? 1.2) - dt) < 0) {
        this.look = 6;
        this.spare();
      }
      this.creep(dt);
      this.flow(dt);
      if (this.seeds?.length) this.plant(4);
      this.paint();
    }
    /** 모서리에서 안쪽으로 번진다. 세 줄 가운데 한 줄씩 돌아가며 셈한다 */
    creep(dt) {
      const { d, q, lim, gw, gh, tw, z, cell: C } = this;
      const from = lerp(1.5, -0.02, this.spread);
      const T = dt * 3;
      const heal = this.k.heal;
      const row = (this.ph = (this.ph + 1) % 3);
      const kx = (C * z) / TS;
      for (let j = row; j < gh; j += 3) {
        const o = j * gw;
        const up = j ? -gw : gw;
        const dn = j < gh - 1 ? gw : -gw;
        const ty = Math.min(this.th - 1, (j * kx) | 0) * tw;
        for (let i = 0; i < gw; i++) {
          const n = o + i;
          const e = q[n];
          const now = d[n];
          if (e <= from && now === 0) continue;
          const v = (e - from) / 0.72;
          const w = (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v)) * lim[n];
          const gap = w - now;
          if (gap > 0.003) {
            const nb = (d[i ? n - 1 : n + 1] + d[i < gw - 1 ? n + 1 : n - 1] + d[n + up] + d[n + dn]) * 0.25;
            const add = gap * Math.min(1, T * heal * (0.12 + nb * 1.7));
            d[n] = now + add;
            this.hot[ty + Math.min(tw - 1, (i * kx) | 0)] += add * 0.05;
          } else if (gap < -0.003) {
            const cut = -gap * Math.min(1, T * 0.3);
            d[n] = now - cut < 0.002 ? 0 : now - cut;
            this.hot[ty + Math.min(tw - 1, (i * kx) | 0)] += cut * 0.05;
          }
        }
      }
    }
    /** 흘러내리는 물줄기와 떨어지는 알갱이 */
    flow(dt) {
      const { st } = this;
      const { left, top } = st.rect;
      for (let i = this.runs.length - 1; i >= 0; i--) {
        const r = this.runs[i];
        if ((r.wait -= dt) > 0) continue;
        const grip = noise(r.y * 0.035 + r.p); // 유리에서는 멈칫멈칫 흐른다
        const goal = Math.max(0, (r.m - 0.62) * 150 * (0.15 + 1.5 * grip * grip));
        r.v += (goal - r.v) * ease(dt, 6);
        const y0 = r.y;
        const x0 = r.x;
        r.y += r.v * dt;
        r.x += (noise(r.y * 0.045 + r.p * 3) - 0.5) * r.v * dt * 0.7;
        const got = this.rub(x0, y0, r.x, r.y, 5.2, 0.8);
        r.m = Math.min(2.6, r.m + got * 0.0011 - r.v * dt * 0.0016);
        if (r.v < 2) r.m -= dt * 0.03;
        if (r.m < 0.6 || r.y > st.vh + 6) this.runs.splice(i, 1);
      }
      const { bits } = this;
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        const y0 = b.y;
        b.vy += 420 * dt;
        b.vx *= 1 - dt * 1.6;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.t -= dt;
        if (b.t < 0 || b.y > st.view.b + 6 || (b.vy > 0 && st.cross(b.x, y0, b.y))) bits.splice(i, 1);
      }
    }
    idle() {
      return !this.runs.length && !this.bits.length;
    }

    /** 달라진 조각만 다시 그린다 */
    paint() {
      const { hot, tw, th } = this;
      const n = tw * th;
      let left = 34; // 한 프레임에 그릴 수 있는 급한 조각
      for (let i = 0; i < n && left; i++) if (hot[i] >= 2) left -= this.tile(i);
      let slow = this.fresh ? 7 : 60; // 처음 한 번은 빠르게 채운다
      for (let k = 0; k < n && slow > 0 && left > 0; k++) {
        const i = (this.scan = (this.scan + 1) % n);
        if (hot[i] > 0.035) slow -= this.tile(i);
        else if (hot[i] > 0) hot[i] += 0.0012; // 조금 바뀐 조각도 반 초 안에는 다시 그려 조각 경계가 남지 않게 한다
      }
      this.fresh ||= hot.every((v) => v < 0.5);
    }
    tile(t) {
      const { tw, gw, d, xi, xf, yi, yf, w, h, px, c } = this;
      this.hot[t] = 0;
      const tx = (t % tw) * TS;
      const ty = ((t / tw) | 0) * TS;
      const x1 = Math.min(w, tx + TS);
      const y1 = Math.min(h, ty + TS);
      if (tx >= w || ty >= h) return 0;
      let most = 0;
      for (let j = yi[ty], e = yi[y1 - 1] + 1; j <= e; j++) for (let i = xi[tx], f = xi[x1 - 1] + 1; i <= f; i++) if (d[j * gw + i] > most) most = d[j * gw + i];
      if (most < 0.006) {
        if (!this.bare[t]) c.clearRect(tx, ty, TS, TS);
        this.bare[t] = 1;
        return 0;
      }
      this.bare[t] = 0;
      const { kind, ink } = this;
      const cloud = cloudTile();
      const [r0, g0, b0] = ink.rgb;
      const A = ink.a * 255;
      const M = TN - 1;
      const dew = kind === 'fog' && dewTile();
      const grain = kind === 'dust' && grainTile();
      const frost = kind === 'frost' && this.mc.getImageData(tx, ty, TS, TS).data;
      // 두께가 바뀌는 자리의 명암. 칸마다 셈해 두고 사이를 잇는다
      const i0 = xi[tx];
      const j0 = yi[ty];
      const nw = xi[x1 - 1] - i0 + 2;
      const nh = yi[y1 - 1] - j0 + 2;
      const rim = (this.rim ??= new Float32Array(1024));
      const slope = kind === 'fog' ? 46 : 60;
      const cap = kind === 'fog' ? 30 : 42;
      if (!frost)
        for (let j = 0; j < nh; j++)
          for (let i = 0; i < nw; i++) {
            const q = (j0 + j) * gw + i0 + i;
            const v = ((d[q + 1] || 0) - (d[q - 1] || 0) + (d[q + gw] || 0) - (d[q - gw] || 0)) * slope;
            rim[j * nw + i] = v > cap ? cap : v < -cap ? -cap : v;
          }
      for (let y = ty; y < y1; y++) {
        const oj = (yi[y] - j0) * nw - i0;
        const o = yi[y] * gw;
        const fy = yf[y];
        let k = (y - ty) * TS;
        const cy = ((y >> 1) & M) * TN;
        const cy2 = ((y + 211) & M) * TN;
        const ry = (y & M) * TN;
        for (let x = tx; x < x1; x++, k++) {
          const i = o + xi[x];
          const fx = xf[x];
          const p = d[i];
          const q = d[i + 1];
          const r = d[i + gw];
          const s = d[i + gw + 1];
          const u = p + (q - p) * fx;
          const v = r + (s - r) * fx;
          let a = u + (v - u) * fy;
          if (a < 0.006) {
            px[k] = 0;
            continue;
          }
          const n1 = cloud[cy + ((x >> 1) & M)];
          const n2 = cloud[cy2 + ((x + 97) & M)];
          let R = r0;
          let G = g0;
          let B = b0;
          let al;
          if (dew) {
            // 쓸린 자리의 가장자리에 물이 밀려 두꺼워진다
            const e = oj + xi[x];
            const l0 = rim[e] + (rim[e + 1] - rim[e]) * fx;
            const l1 = rim[e + nw] + (rim[e + nw + 1] - rim[e + nw]) * fx;
            const lip = l0 + (l1 - l0) * fy;
            al = a * (0.6 + (n1 * 0.62 + n2 * 0.3) / 255 - 0.02) * A;
            const w1 = dew[ry + (x & M)];
            const on = w1 && a * 255 > w1 >> 8 ? ((w1 & 255) - 128) * ink.dew : 0;
            const l = on + lip + (n2 - 128) * 0.05;
            R += l;
            G += l;
            B += l;
            if (on) al += Math.abs(on) * 0.5;
          } else if (grain) {
            const h = oj + xi[x];
            const l0 = rim[h] + (rim[h + 1] - rim[h]) * fx;
            const l1 = rim[h + nw] + (rim[h + nw + 1] - rim[h + nw]) * fx;
            const l = (n1 - 128) * 0.12 + l0 + (l1 - l0) * fy;
            R += l;
            G += l;
            B += l * 0.8;
            const e = a > 1 ? 1 : a;
            al = e * e * (0.5 + n1 / 330) * A;
            const w1 = grain[ry + (x & M)];
            if (w1 && e * (0.72 + n1 / 460) * 255 > w1 >> 8) {
              const f = (w1 & 255) / 255;
              const { lo, hi } = ink;
              R = lo[0] + (hi[0] - lo[0]) * f + l * 0.6;
              G = lo[1] + (hi[1] - lo[1]) * f + l * 0.6;
              B = lo[2] + (hi[2] - lo[2]) * f + l * 0.5;
              al = 150 + e * 95;
            }
          } else {
            const f = k * 4;
            const on = frost[f + 3] < 90 ? -1 : a * 255 - frost[f];
            const { line } = ink;
            al = a * a * (0.42 + n1 / 430) * A + a * 12;
            if (on > 0) {
              const m = (on > 30 ? 1 : on / 30) * (1 - frost[f + 1] / 290) * ink.la;
              R += (line[0] - R) * m;
              G += (line[1] - G) * m;
              B += (line[2] - B) * m;
              al += (238 - al) * m;
            }
            if (a > 0.25 && ((x * 7919) ^ (y * 104729)) % 1571 === 0) {
              R = G = B = 255; // 반짝이는 얼음 알갱이
              al = 245;
            }
          }
          al = al > 250 ? 250 : al < 0 ? 0 : al;
          R = R > 255 ? 255 : R < 0 ? 0 : R;
          G = G > 255 ? 255 : G < 0 ? 0 : G;
          B = B > 255 ? 255 : B < 0 ? 0 : B;
          px[k] = ((al << 24) | (B << 16) | (G << 8) | R) >>> 0;
        }
        for (let x = x1; x < tx + TS; x++, k++) px[k] = 0;
      }
      c.putImageData(this.img, tx, ty, 0, 0, x1 - tx, y1 - ty);
      return 1;
    }

    front(c) {
      const { st } = this;
      const { left, top } = st.rect;
      const dark = st.outDark;
      if (this.runs.length) {
        const bead = N.dropSprite(dark);
        for (const r of this.runs) {
          const k = 1.5 + r.m * 1.35;
          const long = 1 + clamp(r.v / 190, 0, 0.6);
          c.drawImage(bead, r.x - left - k, r.y - top - k * long, k * 2, k * 2 * long);
        }
      }
      if (this.bits.length) {
        c.fillStyle = dark ? '#e6f0fa' : '#a9c4dd';
        for (const b of this.bits) {
          c.globalAlpha = clamp(b.t * 2, 0, 1);
          c.beginPath();
          c.moveTo(b.x + b.r * Math.cos(b.a) * 1.6, b.y + b.r * Math.sin(b.a) * 1.6);
          c.lineTo(b.x + b.r * Math.cos(b.a + 2.2), b.y + b.r * Math.sin(b.a + 2.2));
          c.lineTo(b.x + b.r * Math.cos(b.a + 4), b.y + b.r * Math.sin(b.a + 4));
          c.fill();
        }
        c.globalAlpha = 1;
      }
    }
    save() {
      return { kind: this.kind, age: Math.round(this.age) };
    }
  }

  N.Glass = Glass;
  void sprite;
})();

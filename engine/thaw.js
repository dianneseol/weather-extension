/* 날씨 검색창 엔진 — 진눈깨비: 비에 눈이 녹고, 녹은 물이 얼고, 그 위에 다시 눈이 쌓인다
 *
 * 칸마다 아래에서부터 얼음, 물, 눈의 세 층을 셉니다.
 *   비가 굵어지면   빗방울이 떨어진 자리의 눈이 패이고, 녹은 만큼 물이 되어 낮은 곳에 고입니다.
 *   눈으로 바뀌면   물웅덩이의 가장자리부터 얼어 들어갑니다. 언 만큼 바닥이 높아집니다.
 *   눈이 이어지면   얼음 위에 새 눈이 덮입니다.
 */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N || N.Thaw) return;
  const { clamp, lerp, rand, noise, resample, smooth } = N.u;
  const { DX } = N.Drift;
  const RAIN = 11; // 비가 굵은 시간(초)
  const TURN = 3; // 바뀌는 시간
  const SNOW = 15; // 눈이 굵은 시간

  class Thaw {
    constructor(st, snow, saved, rest) {
      this.rest = rest; // 눈이 그친 뒤에 남은 눈을 맡을 때 { wet, temp }
      this.st = st;
      this.snow = snow;
      this.t = saved?.t ?? 0;
      this.beat = 0;
      this.skins = new Map();
      for (const g of st.grounds) {
        const k = { g, D: snow.drift(g), seed: rand(99), n: 0, chill: new Float32Array(0) };
        this.skins.set(g, k);
        this.fit(k);
        const old = saved?.ice?.[g.id];
        const most = this.most(g);
        for (let i = 0; i < k.n; i++) {
          // 처음부터 군데군데 언 자리가 있다
          k.ice[i] = old ? lerp(old[Math.floor((i / k.n) * (old.length - 1))], old[Math.ceil((i / k.n) * (old.length - 1))], ((i / k.n) * (old.length - 1)) % 1) : rest ? 0 : most * 0.72 * smooth(0.46, 0.66, noise(i * 0.03 + k.seed));
        }
        g.ice = (x) => this.at(k, x);
        k.D.rebase();
      }
      this.turn(0);
    }
    leave() {
      for (const g of this.st.grounds) g.ice = null;
    }
    most(g) {
      return g === this.st.bar ? 3 : this.st.busy ? 5 : 8;
    }
    fit(k) {
      if (k.D.n === k.n) return;
      k.n = k.D.n;
      k.ice = resample(k.ice, k.n);
    }
    at(k, x) {
      const p = (x - k.D.x0) / DX;
      if (p < 0 || p > k.n - 1) return 0;
      const i = Math.min(k.n - 2, p | 0);
      return lerp(k.ice[i], k.ice[i + 1], p - i);
    }
    /** 비가 굵은 정도(wet)와 눈이 굵은 정도(cold)를 시간에 따라 바꾼다 */
    turn(dt) {
      if (this.rest) {
        // 비가 오면 녹기만 하고, 추우면 남은 물이 언다
        this.mix = this.rest.wet ? 1 : this.rest.temp > 0 ? 0.7 : 0;
        this.wet = 1;
        this.cold = 1 - this.mix;
        return;
      }
      this.t = (this.t + dt) % (RAIN + SNOW + TURN * 2);
      const { t } = this;
      this.mix = t < RAIN ? 1 : t < RAIN + TURN ? 1 - smooth(0, 1, (t - RAIN) / TURN) : t < RAIN + TURN + SNOW ? 0 : smooth(0, 1, (t - RAIN - TURN - SNOW) / TURN);
      this.wet = lerp(0.1, 1.5, this.mix);
      this.cold = 1 - this.mix;
    }

    /** 빗방울이 눈에 떨어짐: 그 자리가 패이고 물이 된다 */
    melt(x, vol, g) {
      const k = this.skins.get(g);
      const { D } = k;
      const c = D.idx(x);
      const deep = g === this.st.bar ? 0.5 : 1.15;
      let got = 0;
      for (let j = -2; j <= 2; j++) {
        const i = c + j;
        if (i < 0 || i >= D.n) continue;
        const m = Math.min(D.d[i], deep * [0.3, 0.8, 1, 0.8, 0.3][j + 2]);
        D.d[i] -= m;
        got += m * DX;
      }
      const w = this.st.water;
      w.pool(g).add(x, vol * 0.5 + got * 0.36);
      if (Math.random() < 0.35) w.spray(x, g.top(x) - 1, 1, 0.45);
    }

    step(dt) {
      this.turn(dt);
      const { st, cold, mix } = this;
      for (const k of this.skins.values()) {
        const { g, D } = k;
        this.fit(k);
        const { ice } = k;
        const P = st.water.pool(g);
        if (k.chill.length !== P.n) k.chill = resample(k.chill, P.n);
        const { chill } = k;
        const most = this.most(g);
        const bar = g === st.bar;
        const rate = dt * (bar ? 0.55 : 1.5);
        const shift = Math.round((P.x0 - D.x0) / DX);
        // 물웅덩이의 가장자리에서 얼기 시작해 안쪽으로 번진다
        if (cold > 0.35) {
          for (let i = 0; i < P.n; i++) {
            if (P.h[i] < 0.16) {
              chill[i] = Math.max(0, chill[i] - dt * 0.5);
              continue;
            }
            const by = Math.max(i ? chill[i - 1] : 0, i < P.n - 1 ? chill[i + 1] : 0);
            const edge = i < 2 || i > P.n - 3 || P.h[i - 2] < 0.16 || P.h[i + 2] < 0.16;
            chill[i] = Math.min(1, chill[i] + dt * cold * (by > 0.5 ? 7 : edge ? 0.7 : 0.03));
            const j = i + shift;
            if (chill[i] < 0.2 || j < 0 || j >= k.n) continue;
            const q = Math.min(P.h[i], rate * chill[i]);
            P.h[i] -= q;
            P.u[i] *= 1 - Math.min(1, dt * 9 * chill[i]); // 어는 물은 출렁이지 않는다
            if (ice[j] < most * (0.75 + 0.5 * noise(j * 0.05 + k.seed))) ice[j] += q * 1.08;
          }
        } else for (let i = 0; i < P.n; i++) chill[i] = Math.max(0, chill[i] - dt * 1.4);

        if (++this.beat % 4) continue;
        // 비가 오래 닿는 얼음과 우산 아래의 얼음은 서서히 줄고, 겉은 매끈해진다
        const T = dt * 8;
        let prev = ice[0];
        for (let i = 0; i < k.n; i++) {
          const v = ice[i];
          const bare = D.d[i] < 0.8;
          let cut = mix * (bare ? 0.13 : 0.02) * T * (bar ? 0.4 : 1);
          if (D.hid[i] > 0.5) cut += 0.35 * T;
          const next = i < k.n - 1 ? ice[i + 1] : v;
          ice[i] = Math.max(0, v - Math.min(v, cut) + Math.min(0.2, T * 0.8) * (prev + next - 2 * v) * 0.5);
          prev = v;
        }
        D.rebase();
        P.rebed();
      }
    }

    /** 물 위에 그린다 */
    films(c) {
      for (const k of this.skins.values()) this.film(c, k, this.st.outDark);
    }
    /** 언 층. 옅은 하늘빛에 결과 반짝임을 넣어 물과 다르게 보이게 한다 */
    draw(c) {
      const dark = this.st.outDark;
      for (const k of this.skins.values()) {
        const { g, D, ice, n } = k;
        const X = (i) => D.x0 + i * DX;
        const Y = (i) => g.bed(X(i));
        let i = 0;
        while (i < n) {
          while (i < n && ice[i] < 0.4) i++;
          if (i >= n) break;
          let j = i;
          while (j + 1 < n && ice[j + 1] >= 0.4) j++;
          const top = (first) => {
            if (first) c.moveTo(X(i) - 3, Y(i));
            else c.lineTo(X(i) - 3, Y(i));
            for (let q = i; q <= j; q++) c.lineTo(X(q), Y(q) - ice[q]);
            c.lineTo(X(j) + 3, Y(j));
          };
          c.beginPath();
          top(true);
          for (let q = j; q >= i; q -= 2) c.lineTo(X(q), Y(q));
          c.closePath();
          const h = this.most(g) * 1.2;
          const f = c.createLinearGradient(0, g.y - h, 0, g.y);
          if (dark) {
            f.addColorStop(0, 'rgba(186,214,238,.78)');
            f.addColorStop(1, 'rgba(104,142,178,.82)');
          } else {
            f.addColorStop(0, 'rgba(208,230,246,.97)');
            f.addColorStop(1, 'rgba(146,188,220,.95)');
          }
          c.fillStyle = f;
          c.fill();
          c.save();
          c.clip();
          // 얼음 속의 금과 기포
          c.lineCap = 'round';
          for (let q = i - (i % 9); q < j; q += 9) {
            const r = noise(q * 3.7 + k.seed);
            if (r < 0.42 || ice[clamp(q, i, j)] < 1.6) continue;
            const x = X(q);
            const y = Y(clamp(q, 0, n - 1));
            const v = ice[clamp(q, i, j)];
            c.strokeStyle = `rgba(255,255,255,${(dark ? 0.3 : 0.75) * r})`;
            c.lineWidth = lerp(0.8, 2.6, noise(q * 1.9 + k.seed));
            c.beginPath();
            c.moveTo(x, y);
            c.lineTo(x + v * (0.7 + r), y - v);
            c.stroke();
          }
          c.beginPath();
          top(true);
          c.lineWidth = g === this.st.bar ? 2.2 : 3.4;
          c.strokeStyle = dark ? 'rgba(240,248,255,.5)' : 'rgba(255,255,255,.95)';
          c.stroke();
          c.beginPath();
          top(true);
          c.lineWidth = 1.4;
          c.strokeStyle = dark ? 'rgba(222,238,252,.8)' : 'rgba(96,146,190,.75)';
          c.stroke();
          c.restore();
          i = j + 1;
        }
        
      }
    }
    /** 얼기 시작한 물은 겉에 하얀 살얼음이 덮인다 */
    film(c, k, dark) {
      const P = this.st.water.pools.get(k.g);
      if (!P || this.cold < 0.35 || k.chill.length !== P.n) return;
      const Y = (i) => k.g.base(P.x0 + i * DX) - P.h[i];
      c.lineCap = 'butt';
      c.lineWidth = k.g === this.st.bar ? 1.8 : 2.8;
      c.strokeStyle = dark ? 'rgba(236,246,255,.85)' : '#ffffff';
      for (const [lo, a] of [
        [0.2, 0.4],
        [0.6, 0.55],
      ]) {
        c.globalAlpha = a;
        c.beginPath();
        let on = false;
        for (let i = 0; i < P.n; i++) {
          if (k.chill[i] < lo || P.h[i] < 0.3) {
            on = false;
            continue;
          }
          if (on) c.lineTo(P.x0 + i * DX, Y(i) + 1);
          else c.moveTo(P.x0 + i * DX, Y(i) + 1);
          on = true;
        }
        c.stroke();
      }
      c.globalAlpha = 1;
    }
    save() {
      const ice = {};
      for (const [g, k] of this.skins) ice[g.id] = Array.from({ length: 48 }, (_, i) => +k.ice[Math.round((i / 47) * (k.n - 1))].toFixed(1));
      return { t: +this.t.toFixed(1), ice };
    }
  }

  N.Thaw = Thaw;
})();

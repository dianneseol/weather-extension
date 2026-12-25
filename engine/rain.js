/* 날씨 검색창 엔진 — 비와 번개 */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N || N.Rain) return;
  const { clamp, lerp, rand, noise } = N.u;

  class Rain {
    name = 'rain';
    constructor(st, wx) {
      this.st = st;
      this.level = clamp(wx.level ?? 0.45, 0.08, 1);
      this.storm = wx.kind === 'storm';
      this.fall = 1050;
      this.lean = clamp(wx.windX || 0, -1, 1) * (this.storm ? 0.2 : 0.14) + 0.012; // 가로/세로 기울기
      this.slant = this.lean;
      this.drops = [];
      this.flash = 0;
      this.bolt = null;
      this.nextBolt = rand(3.5, 7);
      this.layout();
      const w = st.water;
      w.face = this.level * (!st.still ? 5 : 3);
      if (!wx.slush && !st.live && !st.snow && !w.had) {
        w.pool(st.bar).fill(!st.still ? 3.2 : 2.4);
        w.pool(st.floor).fill(st.busy ? 4 : 8);
      }
    }
    leave() {
      this.st.water.face = 0;
    }
    layout() {
      const v = this.st.view;
      const area = ((v.r - v.l) / 800) * ((v.b - v.t) / 320);
      const crowd = !this.st.still ? (this.st.busy ? 0.4 : 0.72) : 0.5;
      this.want = Math.round(clamp(area, 0.2, 9) * crowd * lerp(26, 110, this.level) * (this.st.calm ? 0.4 : 1));
      // 빗방울 하나에 실리는 물의 양: 화면 크기와 상관없이 비의 세기만큼 고이게 한다
      const near = this.want * 0.45;
      const per = (near * this.fall) / Math.max(200, v.b - v.t); // 1초에 닿는 앞쪽 빗방울 수
      this.vol = (lerp(0.2, 0.75, this.level) * (v.r - v.l)) / Math.max(1, per);
    }
    drop(d = {}, first) {
      const v = this.st.view;
      const run = this.slant * (v.b - v.t);
      d.z = rand(0.72, 1.15);
      d.x = rand(v.l - Math.max(0, run) - 10, v.r - Math.min(0, run) + 10);
      d.y = first ? rand(v.t, this.st.low) : v.t - rand(90);
      d.far = Math.random() < 0.55; // 검색창 뒤로 지나 바닥까지 내리는 비
      if (first && !d.far && d.x > 0 && d.x < this.st.W && d.y > 0) d.y = v.t - rand(80);
      d.v = this.fall * d.z * (d.far ? 0.9 : 1);
      return d;
    }
    step(dt) {
      const { st, drops } = this;
      const u = st.umb;
      // 우산을 펴면 바람이 잦아들어, 막힌 자리가 우산 바로 아래와 맞는다
      const calm = u ? lerp(1, 0.3, clamp(u.open, 0, 1)) : 1;
      this.slant += (this.lean * (0.75 + 0.5 * noise(st.time * 0.35)) * calm - this.slant) * Math.min(1, dt * 1.6);
      st.slant = this.slant;
      // 진눈깨비는 비가 잦아들었다 굵어지기를 되풀이한다
      const thaw = st.snow?.thaw;
      const want = Math.round(this.want * (thaw ? thaw.wet : 1));
      if (drops.length < want) for (let n = this.ready ? Math.max(1, (want - drops.length) >> 5) : want; n > 0; n--) drops.push(this.drop({}, !this.ready));
      this.ready = true;
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        if (d.y < st.view.t && drops.length > want) {
          drops.splice(i, 1);
          continue;
        }
        const x0 = d.x;
        const y0 = d.y;
        d.y += d.v * dt;
        d.x += d.v * this.slant * dt;
        if (u && u.on && u.shades(d.x, d.y, this.slant)) {
          const hit = u.catches(x0, y0) || u.catches(d.x, y0);
          if (hit && !d.far) u.rain(hit, d.z);
          this.drop(d);
          continue;
        }
        if (thaw && !d.far && st.snow.drench(d.x, d.y)) {
          st.water.spray(d.x, d.y - 2, 1, 0.5);
          this.drop(d);
          continue;
        }
        const hit = st.cross(d.x, y0, d.y, d.far);
        if (hit) {
          if (!d.far || Math.random() < 0.5) st.water.hit(d.x, this.vol * (d.far ? 0.8 : 1), hit.g, d.far ? 0.8 : 1);
          this.drop(d);
        } else if (!d.far && d.x > 0 && d.x < st.W && d.y > 6 && y0 < st.H && d.y < st.H + 6) this.drop(d);
        else if (d.y > st.view.b + 20) this.drop(d);
      }
      if (this.storm) {
        this.flash = Math.max(0, this.flash - dt * 2.4);
        if (this.bolt && (this.bolt.t += dt * 2.6) > 1) this.bolt = null;
        if ((this.nextBolt -= dt) < 0) {
          this.nextBolt = !st.still ? rand(8, 15) : rand(14, 24);
          this.strike();
        }
      }
    }
    /** 번개: 씌운 우산이 있으면 우산 꼭지에 떨어지기도 한다 */
    strike(fromX, fromY) {
      const { st } = this;
      const u = st.umb;
      if (st.time < (this.boltLock || 0)) return;
      this.boltLock = st.time + 0.8;
      const onUmb = u && u.mode !== 'dock' && u.open > 0.8 && Math.random() < 0.6;
      const tip = onUmb && u.world(0, -u.Rh - 6);
      const land = !onUmb && st.floor && Math.random() < 0.45 ? st.floor : st.bar;
      const near = fromX ?? (land.x0 + land.x1) / 2;
      let tx = onUmb ? tip.x : clamp(near + rand(-1, 1) * Math.min(land.w * 0.42, 260), land.x0 + 20, land.x1 - 20);
      let ty = onUmb ? tip.y : land.top(tx);
      if (!onUmb && st.shaded(tx, ty - 2)) [tx, ty] = [u.world(0, -u.Rh - 6).x, u.world(0, -u.Rh - 6).y];
      let pts = [
        [fromX ?? tx + rand(-70, 70), fromY ?? st.view.t - 4],
        [tx, ty],
      ];
      const len = Math.hypot(pts[0][0] - tx, pts[0][1] - ty);
      let off = clamp(len * 0.17, 4, 70);
      for (let k = 0; k < (len < 60 ? 3 : len < 260 ? 5 : 6); k++) {
        const next = [pts[0]];
        for (let i = 1; i < pts.length; i++) {
          const [a, b] = [pts[i - 1], pts[i]];
          next.push([(a[0] + b[0]) / 2 + rand(-off, off), (a[1] + b[1]) / 2 + rand(-off, off) * 0.35], b);
        }
        pts = next;
        off *= 0.52;
      }
      const twigs = [];
      for (let i = 3; i < pts.length - 4; i += 4)
        if (Math.random() < 0.55) {
          const [x, y] = pts[i];
          const s = rand(-1, 1) < 0 ? -1 : 1;
          twigs.push([
            [x, y],
            [x + s * rand(8, 18), y + rand(6, 14)],
            [x + s * rand(16, 34), y + rand(16, 32)],
          ]);
        }
      this.bolt = { pts, twigs, t: 0 };
      this.glare = [tx, ty];
      this.flash = st.calm ? 0 : !st.still ? 1 : 0.6;
      for (const b of st.water.beads) b.go = true; // 천둥에 물방울이 우르르 흘러내린다
      if (onUmb) {
        u.shake();
        u.va += rand(-3, 3);
      } else {
        for (let k = -3; k <= 3; k++) st.water.hit(clamp(tx + k * 7, land.x0 + 2, land.x1 - 2), 6, land, 1.6);
        st.water.spray(tx, ty - 2, 12, 1.5);
      }
    }
    typed(x) {
      if (!this.st.shaded(x, -2)) this.st.water.hit(x, 4, this.st.bar, 1.2);
    }
    tap(x) {
      if (!this.st.shaded(x, -2)) this.st.water.hit(x, 6, this.st.bar, 1.8);
    }

    streaks(c, far) {
      const { st } = this;
      const ink = st.outDark ? '206,220,234' : '88,116,144';
      const soft = st.busy ? 0.75 : 1;
      const v = st.view;
      c.lineCap = 'round';
      // 글 위로 지나는 비는 옅게, 빈자리의 비는 또렷하게
      for (const open of st.gut ? [true, false] : [true])
        for (const [lo, hi, a, w] of [
          [0, 0.9, 0.24, 0.85],
          [0.9, 2, 0.4, 1.15],
        ]) {
          c.strokeStyle = `rgba(${ink},${a * soft * (far ? 0.7 : 1) * (open ? 1 : 0.55)})`;
          c.lineWidth = w;
          c.beginPath();
          for (const d of this.drops) {
            if (d.far !== far || d.z < lo || d.z >= hi || d.y < v.t || (st.gut && st.airy(d.x) > 0.5 !== open)) continue;
            const len = 19 * d.z + 4;
            c.moveTo(d.x, d.y);
            c.lineTo(d.x - this.slant * len, d.y - len);
          }
          c.stroke();
        }
    }
    shift(dx, dy) {
      N.slide(this.drops, dx, dy);
      this.bolt = null;
    }
    back(c) {
      this.streaks(c, true);
    }
    mid(c) {
      this.streaks(c, false);
    }
    front(c) {
      const { st } = this;
      if (this.flash > 0.02) {
        const v = st.view;
        const f = this.flash * this.flash;
        const [fx, fy] = this.glare || [st.W / 2, 0];
        const g = c.createRadialGradient(fx, fy, 0, fx, fy, 760);
        const tint = st.outDark ? '206,212,244' : '120,122,168';
        g.addColorStop(0, `rgba(${tint},${(st.outDark ? 0.42 : 0.3) * f})`);
        g.addColorStop(1, `rgba(${tint},0)`);
        c.fillStyle = g;
        c.fillRect(v.l, v.t, v.r - v.l, v.b - v.t);
      }
      if (this.bolt) {
        const { pts, twigs, t } = this.bolt;
        const a = t < 0.12 ? 1 : (1 - t) ** 1.4 * (Math.sin(t * 40) > -0.3 ? 1 : 0.55);
        const line = (list) => {
          c.beginPath();
          c.moveTo(...list[0]);
          for (const p of list.slice(1)) c.lineTo(...p);
          c.stroke();
        };
        c.lineJoin = c.lineCap = 'round';
        for (const [w, col] of [
          [12, `rgba(150,140,236,${0.12 * a})`],
          [5, `rgba(142,130,232,${0.28 * a})`],
          [1.8, st.outDark ? `rgba(255,253,245,${a})` : `rgba(98,84,196,${a})`],
        ]) {
          c.strokeStyle = col;
          c.lineWidth = w;
          line(pts);
          c.lineWidth = w * 0.55;
          twigs.forEach(line);
        }
      }
    }
  }

  N.Rain = Rain;
})();

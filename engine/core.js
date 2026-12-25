/* 날씨 검색창 엔진 — 공통 도구와 무대(Stage)
 *
 * 페이지의 글자, 색, 크기는 건드리지 않습니다. 투명한 그림판을 화면 위에 얹을 뿐입니다.
 *
 * 좌표계: 검색창의 왼쪽 위가 (0, 0), 오른쪽 아래가 (W, H)입니다. 위쪽 하늘은 y가 음수입니다.
 * 무대는 늘 화면 전체입니다. 페이지에 따라 두 가지만 달라집니다.
 *   busy : 읽을 글이 많은 곳(포털, 검색 결과). 옅고 좁게 보입니다.
 *   still: 검색 결과. 검색바 위에서는 아무것도 누를 수 없고, 눈 놀이는 창 바닥과 우산 위에서만 합니다.
 * 무엇인가 쌓일 수 있는 면은 모두 Ground로 다룹니다.
 */
(() => {
  'use strict';
  const N = (globalThis.NALSSI ??= {});
  if (N.Stage) return;

  /* ── 자잘한 도구 ─────────────────────────────── */
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
  const pick = (list) => list[(Math.random() * list.length) | 0];
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  /** 프레임 속도와 무관하게 부드럽게 따라가기 위한 비율 */
  const ease = (dt, k) => 1 - Math.exp(-k * dt);
  const hash = (n) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const noise = (x) => {
    const i = Math.floor(x);
    const f = x - i;
    return lerp(hash(i), hash(i + 1), f * f * (3 - 2 * f));
  };
  /** 폭이 바뀌었을 때 높이 배열을 새 칸 수로 옮긴다 */
  const resample = (old, n) => {
    const out = new Float32Array(n);
    if (!old || old.length < 2) return out;
    for (let i = 0; i < n; i++) {
      const p = (i / (n - 1)) * (old.length - 1);
      const k = Math.min(old.length - 2, Math.floor(p));
      out[i] = lerp(old[k], old[k + 1], p - k);
    }
    return out;
  };

  const sprites = new Map();
  /** 자주 그리는 작은 그림은 한 번만 그려 두고 재사용 */
  const sprite = (key, w, h, draw, k = 3) => {
    let s = sprites.get(key);
    if (!s) {
      s = document.createElement('canvas');
      s.width = Math.ceil(w * k);
      s.height = Math.ceil(h * k);
      const c = s.getContext('2d');
      c.scale(k, k);
      draw(c, w, h);
      sprites.set(key, s);
    }
    return s;
  };

  N.u = { TAU, clamp, lerp, rand, pick, smooth, ease, hash, noise, resample, sprite };

  /* ── 페이지 색 읽기 (바꾸지는 않는다) ─────────── */
  let probe;
  const rgba = (color) => {
    probe ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', {
      willReadFrequently: true,
    });
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = '#000';
    probe.fillStyle = color;
    probe.fillRect(0, 0, 1, 1);
    return probe.getImageData(0, 0, 1, 1).data;
  };
  const isDarkAt = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const [r, g, b, a] = rgba(getComputedStyle(e).backgroundColor);
      if (a > 140) return (r * 0.299 + g * 0.587 + b * 0.114) / 255 < 0.45;
    }
    const scheme = getComputedStyle(document.documentElement).colorScheme;
    return scheme.includes('dark') && matchMedia('(prefers-color-scheme: dark)').matches;
  };

  /* ── 무엇인가 쌓이는 면 ──────────────────────── */
  class Ground {
    constructor(id) {
      this.id = id; // bar 검색창 윗면, floor 화면 바닥
      this.x0 = this.x1 = this.y = 0;
      this.a = this.b = 0; // 왼쪽·오른쪽 위 모서리의 둥글기
      this.depth = null; // 쌓인 것의 두께를 돌려주는 함수 (눈·모래가 채운다)
      this.ice = null; // 언 두께를 돌려주는 함수 (진눈깨비가 채운다)
      this.silt = null; // 깔린 모래의 두께를 돌려주는 함수. 눈과 물은 모래 위에 놓인다
    }
    get w() {
      return this.x1 - this.x0;
    }
    has(x) {
      return x >= this.x0 && x <= this.x1;
    }
    /** 딛고 설 수 있는 바닥의 높이. 얼음이 얼면 그 위가 바닥이다 */
    base(x) {
      return this.bed(x) - (this.ice ? this.ice(x) : 0);
    }
    /** 모래까지 셈한 바닥. 얼음은 이 위에 언다 */
    bed(x) {
      return this.raw(x) - (this.silt ? this.silt(x) : 0);
    }
    /** 맨바닥의 높이 */
    raw(x) {
      const { x0, x1, a, b } = this;
      if (x < x0 + a) {
        const d = a - clamp(x - x0, 0, a);
        return this.y + a - Math.sqrt(Math.max(0, a * a - d * d));
      }
      if (x > x1 - b) {
        const d = clamp(x, x1 - b, x1) - (x1 - b);
        return this.y + b - Math.sqrt(Math.max(0, b * b - d * d));
      }
      return this.y;
    }
    /** 쌓인 것까지 포함한 높이 */
    top(x) {
      return this.base(x) - (this.depth ? this.depth(x) : 0);
    }
  }
  N.Ground = Ground;

  /* ── 무대 ────────────────────────────────────── */
  class Stage {
    constructor(box, input, opt = {}) {
      this.box = box;
      this.input = input;
      this.opt = opt;
      this.busy = !!opt.busy; // 읽을거리가 많은 곳(포털, 검색 결과)
      this.still = !!opt.still; // 검색바에서는 놀지 않는 곳(검색 결과)
      this.bar = new Ground('bar');
      this.floor = new Ground('floor');
      this.grounds = [this.bar, this.floor];
      this.lift = 0; // 화면 맨 아래에서 바닥을 띄운 높이
      this.ledge = false; // 페이지에 원래 있는 가로선을 바닥으로 삼았는지
      this.notes = []; // 바닥 바로 위에 있는 글자. 눈이 덮지 않게 비켜 쌓는다
      this.crown = 118; // 검색창 위로 로고가 차지한 높이
      this.nook = 0;
      this.gut = null; // 글이 없는 양옆 빈자리
      this.W = 0;
      this.H = 0;
      this.rad = [0, 0, 0, 0];
      this.view = { l: 0, t: 0, r: 0, b: 0 };
      this.room = 0; // 검색창 위로 쓸 수 있는 높이
      this.layers = [];
      this.umb = null;
      this.time = 0;
      this.alive = true;
      this.visible = false;
      this.covered = false;
      this.tabs = []; // 페이지에서 펼쳐진 메뉴와 사이드바. 날씨는 이 뒤로 가려진다
      this.known = new WeakSet(); // 메뉴로 확인된 창
      this.home = new WeakSet(); // 처음부터 페이지에 있던 판
      this.gestureAt = this.scrollAt = -1e6;
      this.below = 1; // 검색어 제안 목록이 펼쳐지면 0에 가까워져 그 자리의 그림을 감춘다
      this.ptr = { x: -9e3, y: -9e3, vx: 0, vy: 0, t: -1e6, fresh: false, path: [], trail: [] };
      this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.readTheme();
      this.build();
      this.slowSync();
      this.sync();
      this.water = new N.Water(this);
      this.bind();
      if (!opt.manual) this.raf = requestAnimationFrame(this.frame);
    }

    /* 배치 */
    build() {
      const el = (css, tag = 'div') => {
        const e = document.createElement(tag);
        e.style.cssText = css;
        return e;
      };
      this.host = el('all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483000;pointer-events:none;');
      this.host.setAttribute('aria-hidden', 'true');
      this.root = this.host.attachShadow({ mode: 'closed' });
      this.under = el('position:absolute;left:0;top:0;pointer-events:none;opacity:0;transition:opacity .25s;'); // 안개·모래·성에가 끼는 창
      this.canvas = el('position:absolute;left:0;top:0;pointer-events:none;opacity:0;transition:opacity .25s;', 'canvas');
      this.ctx = this.canvas.getContext('2d');
      this.catcher = el('position:absolute;left:0;top:0;pointer-events:none;touch-action:none;user-select:none;-webkit-user-select:none;');
      this.snowfill = el('position:absolute;left:0;top:0;pointer-events:none;opacity:0;transition:opacity .4s;'); // 띄운 바닥 아래를 채우는 눈
      // 겹겹의 틀마다 구멍을 하나씩 뚫는다. 메뉴끼리 겹쳐도 어긋나지 않는다
      this.panes = Array.from({ length: 4 }, () => el('position:absolute;left:0;top:0;pointer-events:none;'));
      this.panes.forEach((p, i) => i && this.panes[i - 1].append(p));
      this.panes[3].append(this.under, this.canvas);
      this.root.append(this.snowfill, this.panes[0], this.catcher); // snowfill은 바탕을 밝히는 효과 때문에 틀 밖에 두고 따로 뚫는다
      document.documentElement.append(this.host);
    }

    /** 페이지가 밝은지 어두운지. 시스템 설정에 따라 페이지가 바뀌면 그림도 따라간다 */
    readTheme() {
      const box = isDarkAt(this.box);
      const out = isDarkAt(this.box.parentElement);
      const changed = this.outDark !== undefined && (box !== this.boxDark || out !== this.outDark);
      this.boxDark = box;
      this.outDark = out;
      if (changed) for (const L of this.layers) L.theme?.();
    }

    /** 매 프레임: 검색창 위치를 따라간다 */
    sync() {
      const q = this.box.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      this.vw = vw;
      this.vh = vh;
      // 큰 화면에서도 가볍도록 전체 화소 수에 상한을 둔다
      const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.max(1, Math.sqrt(4.2e6 / Math.max(1, vw * vh))));
      const o = this.rect;
      this.rect = q;
      // 그림판은 화면에 고정하고, 검색창이 움직이면 좌표의 기준점만 옮긴다
      const v = (this.view = { l: -q.left, t: -q.top, r: vw - q.left, b: vh - q.top });
      const bar = this.bar;
      const moved = Math.abs(q.width - this.W) > 0.5 || Math.abs(q.height - this.H) > 0.5;
      const sized = vw !== this.cw || vh !== this.ch || dpr !== this.dpr;
      bar.x0 = 0;
      bar.x1 = q.width;
      bar.y = 0;
      this.setFloor();
      if (o && this.cw !== undefined && (o.left !== q.left || o.top !== q.top)) this.shift(o.left - q.left, o.top - q.top);
      if (q.width > 0 && (moved || sized)) {
        this.W = q.width;
        this.H = q.height;
        if (sized) {
          this.cw = vw;
          this.ch = vh;
          this.dpr = dpr;
          this.canvas.width = Math.max(1, Math.round(vw * dpr));
          this.canvas.height = Math.max(1, Math.round(vh * dpr));
          this.canvas.style.width = vw + 'px';
          this.canvas.style.height = vh + 'px';
          for (const p of this.panes) [p.style.width, p.style.height] = [vw + 'px', vh + 'px'];
          this.ledgeAt = -1e6;
        }
        this.readRadius();
        this.relayout();
      }
      return q;
    }
    /** 띄운 바닥 아래를 화면 끝까지 눈으로 채운다. 그림일 뿐이고, 노는 바닥의 높이는 그대로다 */
    packDown() {
      const { snow, lift } = this;
      const deep = snow && lift && this.shown ? (snow.rest ? snow.meanDeep() : 9) : 0;
      this.filled = deep > 1.5;
      const s = this.snowfill.style;
      const top = Math.round(this.vh - lift);
      // 검색 결과에서는 글을 완전히 덮는다. 첫 화면의 맨 아래 링크와 페이지 끝의 글은 비쳐 보이고 눌린다
      const end = document.documentElement.scrollHeight - innerHeight - scrollY < lift + 36;
      const solid = this.still && !end;
      const pal = N.snowTone(this.outDark);
      const key = [this.filled, lift, top, this.vw, solid, this.outDark].join();
      if (key === this.padKey) return;
      this.padKey = key;
      s.opacity = this.filled ? '1' : '0';
      s.pointerEvents = this.filled && solid ? 'auto' : 'none'; // 덮여서 안 보이는 링크가 눌리지 않게
      if (!this.filled) return;
      Object.assign(s, { width: this.vw + 'px', height: lift + 1 + 'px', transform: `translateY(${top - 1}px)` });
      const seam = `linear-gradient(${pal.base},${pal.base}) 0 0/100% 4px no-repeat`; // 페이지의 가로선을 덮어 이음매가 없게
      const clear = this.outDark ? 'rgba(169,183,201,.3)' : 'rgba(150,182,216,.1)';
      s.background = solid ? `linear-gradient(${pal.base},${this.outDark ? '#f3f6fa' : '#fff'})` : `${seam},linear-gradient(${clear},${clear})`;
      s.backdropFilter = solid || this.outDark ? 'none' : 'brightness(1.12)'; // 회색 바탕은 희게, 글자는 그대로
    }
    setFloor() {
      const { view: v, floor: f } = this;
      f.x0 = v.l;
      f.x1 = v.r;
      f.y = this.low = v.b - this.lift;
    }
    /** 스크롤로 검색창이 움직이면, 화면에 떠 있던 것들은 화면에 그대로 남긴다 */
    shift(dx, dy) {
      const p = this.ptr;
      p.x += dx;
      p.y += dy;
      p.path.length = p.trail.length = 0;
      for (const L of this.layers) L.shift?.(dx, dy);
      this.water?.shift(dx, dy);
    }

    /** 크기가 달라졌을 때만: 장면들이 자리를 다시 잡는다 */
    relayout() {
      const v = this.view;
      this.room = Math.min(-v.t, 300);
      this.bar.x1 = this.W;
      this.bar.a = this.rad[0];
      this.bar.b = this.rad[1];
      this.setFloor();
      this.water?.layout();
      for (const L of this.layers) L.layout?.();
    }

    readRadius() {
      const cs = getComputedStyle(this.box, this.opt.pseudo || null);
      const { W, H } = this;
      const px = (s) => {
        const n = parseFloat(s) || 0;
        return /%/.test(s) ? (n / 100) * Math.min(W, H) : n;
      };
      const [a, b, c, d] = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map(px);
      const f = Math.min(1, W / (a + b || 1), W / (c + d || 1), H / (a + d || 1), H / (b + c || 1));
      this.rad = [a * f, b * f, c * f, d * f];
    }


    /* 메뉴와 사이드바 뒤로 가려지기 */
    /** 화면을 성기게 훑어, 페이지 위에 펼쳐진 창을 찾는다 */
    scan() {
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const seen = new Set();
      const found = [];
      for (let y = 22; y < vh; y += 66)
        for (let x = 26; x < vw; x += 84) {
          const e = document.elementsFromPoint(x, y).find((k) => k !== this.host);
          if (!e || seen.has(e)) continue;
          seen.add(e);
          const t = this.tabOf(e, vw, vh);
          if (t && !found.some((f) => f.el === t.el)) found.push(t);
        }
      this.tabs = found.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 4);
    }
    /**
     * e가 속한 메뉴를 돌려준다. 메뉴로 보는 것은 두 가지뿐이다.
     *   사이드바: 왼쪽 끝에 붙어 세로로 길게 펼쳐진 판
     *   팝업    : 누른 직후에 새로 나타난, 페이지 위에 뜬 판
     * 가로로 넓은 판(페이지 바닥글, 회색 띠)은 언제 나타나도 메뉴가 아니다. 그 위에는 눈이 쌓여야 한다
     */
    tabOf(e, vw, vh) {
      const chain = [];
      for (let k = e; k && k !== document.body && k !== document.documentElement; k = k.parentElement || k.getRootNode().host) {
        if (k.contains(this.box)) break;
        if (k.matches?.('footer,[role="contentinfo"]')) return null;
        chain.push(k);
      }
      const now = performance.now();
      const fresh = now - this.gestureAt < 8000 && this.scrollAt < this.gestureAt;
      const back = rgba(getComputedStyle(document.body).backgroundColor);
      let afloat = false;
      for (let i = chain.length - 1; i >= 0; i--) {
        const k = chain[i];
        const cs = getComputedStyle(k);
        if (cs.position === 'absolute' || cs.position === 'fixed') afloat = true;
        const r = k.getBoundingClientRect();
        if (r.width < 110 || r.height < 70 || r.width > Math.min(vw * 0.9, Math.max(vw * 0.6, 420))) continue;
        const frame = k.tagName === 'IFRAME';
        const bg = rgba(cs.backgroundColor);
        const solid = frame || bg[3] >= 200;
        const tall = r.left < 5 && r.top < 100 && r.height > vh * 0.7 && r.width < Math.max(vw * 0.5, 340);
        const nav = k.matches('nav,aside,[role="navigation"],[role="complementary"],[role="dialog"]');
        const side = tall && (nav || (solid && bg.slice(0, 3).join() !== back.slice(0, 3).join()));
        if (!side && !solid) continue;
        const tab = { el: k, w: r.width, h: r.height, rad: frame ? 28 : Math.min(40, parseFloat(cs.borderTopLeftRadius) || 0) };
        // 구글 앱 메뉴는 틀이 보이는 카드보다 조금 크다
        tab.pad = frame && r.width > 330 && r.width < 420 && /(^|\.)google\./.test(location.hostname) ? [13, 7, 13, 12] : [0, 0, 0, 0];
        if (side || this.known.has(k)) return tab;
        if ((afloat || frame) && fresh && !this.home.has(k)) {
          this.known.add(k);
          return tab;
        }
        if (!fresh) this.home.add(k);
      }
      return null;
    }
    /** 창이 움직이면 구멍도 매 프레임 따라간다 */
    veil() {
      const { tabs } = this;
      if (!tabs.length && !this.cut) return;
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      for (const t of tabs) {
        t.on = t.el.isConnected && (t.el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true);
        if (!t.on) continue;
        const o = t.el.getBoundingClientRect();
        let [l, p, r, b] = [o.left + t.pad[0], o.top + t.pad[1], o.right - t.pad[2], o.bottom - t.pad[3]];
        // 접히는 중인 사이드바는 바깥 틀에 잘려 보이는 만큼만 센다
        for (let k = t.el.parentElement, n = 0; k && k !== document.body && n < 8; k = k.parentElement, n++) {
          if (k.contains(this.box)) break;
          t.clip ??= new Map();
          if (!t.clip.has(k)) t.clip.set(k, getComputedStyle(k).overflowX !== 'visible');
          if (!t.clip.get(k)) continue;
          const q = k.getBoundingClientRect();
          [l, p, r, b] = [Math.max(l, q.left), Math.max(p, q.top), Math.min(r, q.right), Math.min(b, q.bottom)];
        }
        Object.assign(t, { l, t: p, r1: r, b, on: r - l > 4 && b - p > 4 });
      }
      const hole = ({ l, t: p, r1: r, b, rad }, dy = 0) => {
        const q = Math.max(0, Math.min(rad, (r - l) / 2, (b - p) / 2));
        const n = (v) => v.toFixed(1);
        p -= dy;
        b -= dy;
        const arc = (x, y) => `A${n(q)} ${n(q)} 0 0 1 ${n(x)} ${n(y)}`;
        return `M${n(l + q)} ${n(p)}H${n(r - q)}${arc(r, p + q)}V${n(b - q)}${arc(r - q, b)}H${n(l + q)}${arc(l, b - q)}V${n(p + q)}${arc(l + q, p)}Z`;
      };
      const all = `M-9 -9H${vw + 9}V${vh + 9}H-9Z`;
      this.panes.forEach((pane, i) => {
        const css = tabs[i]?.on ? `path(evenodd,"${all}${hole(tabs[i])}")` : 'none';
        if (pane.cut !== css) pane.style.clipPath = pane.cut = css;
      });
      const top = Math.round(vh - this.lift) - 1;
      const low = tabs.filter((t) => t.on && t.b > top);
      const css = low.length ? `path(evenodd,"${all}${low.map((t) => hole(t, top)).join('')}")` : 'none';
      if (this.snowfill.cut !== css) this.snowfill.style.clipPath = this.snowfill.cut = css;
      this.cut = tabs.some((t) => t.on);
    }
    /** 화면의 이 자리가 펼쳐진 창에 가려졌는지 */
    behind(cx, cy) {
      return this.tabs.some((t) => t.on && cx >= t.l && cx <= t.r1 && cy >= t.t && cy <= t.b);
    }

    /** 0.4초마다: 비용이 드는 확인을 모아서 한다 */
    slowSync() {
      const q = this.box.getBoundingClientRect();
      this.rect ??= q;
      this.scan();
      this.veil();
      if (this.W) {
        const before = this.rad.join();
        this.readRadius();
        if (before !== this.rad.join() || Math.abs(Math.min(-this.view.t, 300) - this.room) > 14) this.relayout();
      }
      const cx = q.left + q.width / 2;
      const cy = q.top + q.height / 2;
      if (cy > 0 && cy < window.innerHeight && q.width) {
        const top = document.elementsFromPoint(cx, cy).find((e) => e !== this.host);
        // 메뉴가 검색창을 덮은 것뿐이면 그 자리만 가린다. 화면 전체를 덮는 창이 뜨면 모두 감춘다
        const menu = this.tabs.some((t) => t.on && t.el.contains(top));
        this.covered = !!top && !menu && !this.box.contains(top) && !top.contains(this.box);
      } else this.covered = false;
      this.expanded = this.input?.getAttribute('aria-expanded') === 'true';
      if (this.expanded) this.readDrop(q, cx);
      // 읽는 페이지에서는 스크롤로 검색창이 사라져도 화면의 날씨는 이어진다
      this.visible = !this.covered && q.width > 60 && q.height > 12 && (this.busy || (q.bottom > -60 && q.top < window.innerHeight + 60));
      const now = performance.now();
      this.packDown();
      if (now - (this.ledgeAt ?? -1e6) > 2500) {
        this.ledgeAt = now;
        this.survey(q);
      }
      if ((this.themeTurn = ((this.themeTurn || 0) + 1) % 3) === 0) this.readTheme();
    }

    /** 페이지의 생김새를 살핀다: 바닥으로 삼을 가로선, 로고의 높이, 글이 없는 빈자리 */
    survey(q) {
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const before = [this.lift, this.ledge, this.crown, this.notes.length, this.gut?.join()].join();
      const at = (x, y) => document.elementsFromPoint(x, y).filter((e) => e !== this.host);
      this.notes = [];
      this.ledge = false;
      this.lift = 0;
      if (!this.still) {
        const pool = new Set();
        for (const fx of [0.28, 0.5, 0.72])
          for (let up = 4; up < 134; up += 10)
            for (const e of at(vw * fx, vh - up)) {
              if (pool.has(e) || e.contains(this.box)) continue;
              pool.add(e);
              const kids = e.querySelectorAll('*');
              if (kids.length < 70) for (const k of kids) pool.add(k);
            }
        const page = rgba(getComputedStyle(document.body).backgroundColor).join();
        let line = 0;
        let fill = 0;
        for (const e of pool) {
          const r = e.getBoundingClientRect();
          if (r.width < vw * 0.6 || r.top < q.bottom + 60) continue;
          const cs = getComputedStyle(e);
          const own = rgba(cs.backgroundColor);
          const shown = own[3] > 12 && own.join() !== page;
          const ok = (y) => vh - y >= 38 && vh - y <= 140;
          if (ok(r.top) && ((parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && rgba(cs.borderTopColor)[3] > 20) || (r.height <= 3 && shown))) line = Math.max(line, vh - r.top);
          if (ok(r.bottom) && parseFloat(cs.borderBottomWidth) > 0 && cs.borderBottomStyle !== 'none' && rgba(cs.borderBottomColor)[3] > 20) line = Math.max(line, vh - r.bottom + parseFloat(cs.borderBottomWidth));
          if (ok(r.top) && shown && r.height > 20) fill = Math.max(fill, vh - r.top);
        }
        this.lift = fill || line;
        this.ledge = this.lift > 0;
        // 가로선이 없는 페이지에서는 바닥에서 놀 것이 있는 날씨에만 띄운다
        if (!this.lift && (this.busy ? ['snow', 'sleet'] : ['snow', 'sleet', 'rain', 'storm', 'dust']).includes(this.wx?.kind)) this.lift = 54;
        if (!this.lift && this.busy && (this.snow || this.left)) this.lift = 54;
        if (this.ledge) {
          const y = vh - this.lift;
          const range = document.createRange();
          for (const e of pool)
            for (const n of e.childNodes) {
              if (n.nodeType !== 3 || !n.data.trim()) continue;
              range.selectNodeContents(n);
              const r = range.getBoundingClientRect();
              if (r.width > 4 && r.width < vw * 0.5 && r.bottom <= y + 1 && r.bottom > y - 70) this.notes.push({ l: r.left, r: r.right, h: y - r.bottom });
            }
        }
        // 로고 꼭대기
        this.crown = 118;
        if (!this.busy)
          for (let up = 24; up < Math.min(320, q.top - 60); up += 12)
            for (const f of [0.2, 0.5, 0.8]) if (at(q.left + q.width * f, q.top - up).some((e) => !e.contains(this.box) && e.closest('a,img,svg,canvas,picture'))) this.crown = Math.max(this.crown, up + 12);
      } else {
        this.gut = this.gutters(vw, vh);
        if (['snow', 'sleet'].includes(this.wx?.kind) || this.snow || this.left) this.lift = 22; // 글을 덜 가리게 낮게. 스크롤해도 바닥은 늘 같은 높이에 있다
      }
      // 검색창 오른쪽에서 첫 단추가 나오기 전까지의 빈자리. 구름은 이 안에서만 떠다닌다
      this.nook = q.width;
      if (this.busy) while (this.nook < vw - q.left - 8 && !this.taken(this.nook + 14, q.height * 0.5)) this.nook += 14;
      this.setFloor();
      if (this.W && before !== [this.lift, this.ledge, this.crown, this.notes.length, this.gut?.join()].join()) this.relayout();
    }
    /** 글이 놓이지 않은 양옆의 폭 [왼쪽, 오른쪽] */
    gutters(vw, vh) {
      let l = vw;
      let r = 0;
      let n = 0;
      for (const e of document.querySelectorAll('h1,h2,h3,p,li,img,td,a,button')) {
        const q = e.getBoundingClientRect();
        if (q.bottom < 150 || q.top > vh || q.width < 24 || q.height < 8 || q.width > vw * 0.8 || q.right < 0 || q.left > vw) continue;
        l = Math.min(l, q.left);
        r = Math.max(r, q.right);
        if (++n > 400) break;
      }
      return n ? [Math.max(0, Math.round(l / 20) * 20 - 16), Math.max(0, vw - Math.round(r / 20) * 20 - 16)] : [0, 0];
    }
    /** 글 위인지(0) 빈자리인지(1). 글 위에서는 비와 눈을 옅게 그린다 */
    airy(x) {
      if (!this.gut) return 1;
      const sx = x + this.rect.left;
      return Math.max(1 - smooth(this.gut[0] - 30, this.gut[0] + 30, sx), smooth(this.vw - this.gut[1] - 30, this.vw - this.gut[1] + 30, sx));
    }
    /** 바닥 위 글자를 덮지 않고 쌓일 수 있는 두께 */
    clear(x) {
      const sx = x + this.rect.left;
      let most = 1e3;
      for (const n of this.notes) {
        const d = Math.max(0, n.l - sx, sx - n.r);
        if (d < 70) most = Math.min(most, Math.max(5, n.h - 4) + smooth(8, 70, d) * 60);
      }
      return most;
    }

    /** 펼쳐진 검색어 제안 목록의 자리를 알아낸다 */
    readDrop(q, cx) {
      let el = document.elementsFromPoint(cx, q.bottom + 14).find((e) => e !== this.host);
      let best = null;
      for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
        const r = el.getBoundingClientRect();
        if (r.top < q.bottom - 26 || r.width > q.width * 1.5) break;
        if (r.width > q.width * 0.7) best = r;
      }
      this.list = best && { x: best.left - q.left, y: best.top - q.top, w: best.width, h: best.height };
    }

    /* 검색창 윤곽 */
    arcTop(x) {
      const { W, rad } = this;
      if (x < rad[0]) {
        const d = rad[0] - clamp(x, 0, rad[0]);
        return rad[0] - Math.sqrt(Math.max(0, rad[0] * rad[0] - d * d));
      }
      if (x > W - rad[1]) {
        const d = clamp(x, W - rad[1], W) - (W - rad[1]);
        return rad[1] - Math.sqrt(Math.max(0, rad[1] * rad[1] - d * d));
      }
      return 0;
    }
    arcBottom(x) {
      const { W, H, rad } = this;
      if (x < rad[3]) {
        const d = rad[3] - clamp(x, 0, rad[3]);
        return H - rad[3] + Math.sqrt(Math.max(0, rad[3] * rad[3] - d * d));
      }
      if (x > W - rad[2]) {
        const d = clamp(x, W - rad[2], W) - (W - rad[2]);
        return H - rad[2] + Math.sqrt(Math.max(0, rad[2] * rad[2] - d * d));
      }
      return H;
    }
    /** (x, y0)→(x, y1)로 떨어질 때 처음 닿는 면. far면 검색창 뒤로 지나간다 */
    cross(x, y0, y1, far) {
      let best = null;
      for (const g of this.grounds) {
        if ((far && g !== this.floor) || !g.has(x)) continue;
        const y = g.top(x);
        if (y0 <= y + 2 && y1 >= y && (!best || y < best.y)) best = { g, y };
      }
      return best;
    }
    /** (x, y) 바로 아래에 있는 면 */
    beneath(x, y) {
      let best = null;
      for (const g of this.grounds) if (g.has(x) && g.top(x) >= y - 6 && (!best || g.top(x) < best.top(x))) best = g;
      return best;
    }
    /** 우산 그늘인지. slant는 떨어지는 방향의 기울기(가로/세로) */
    shaded(x, y, slant = 0) {
      return !!this.umb && this.umb.shades(x, y, slant);
    }
    trace(c) {
      c.roundRect(0, 0, this.W, this.H, this.rad);
    }

    /* 매 프레임 */
    frame = (now) => {
      if (!this.alive) return;
      this.raf = requestAnimationFrame(this.frame);
      const gap = (now - (this.prev ?? now - 16)) / 1000;
      if (gap < (this.focused === false ? 1 / 31 : 0)) return; // 창이 뒤에 있으면 30fps로 절약
      this.prev = now;
      try {
        this.tick(Math.min(gap, 0.05), now);
      } catch (err) {
        console.warn('[날씨 검색창]', err);
        this.destroy();
      }
    };

    tick(dt, now) {
      if (now - (this.slowAt ?? -1e6) > 400) {
        this.slowAt = now;
        this.focused = document.hasFocus();
        this.slowSync();
      }
      this.sync();
      if (now < (this.scanUntil || 0) && now - (this.scannedAt || 0) > 50) {
        this.scannedAt = now;
        this.scan();
      }
      this.veil();
      const show = this.visible && this.layers.length > 0;
      if (show !== this.shown) {
        this.shown = show;
        this.canvas.style.opacity = this.under.style.opacity = show ? '1' : '0';
        if (!show) this.catcher.style.pointerEvents = 'none';
        this.packDown();
      }
      const p = this.ptr;
      if (!show) {
        p.path.length = 0;
        return;
      }
      p.fresh = now - p.t < 80;
      if (!p.fresh) p.vx = p.vy = 0;
      this.below = lerp(this.below, this.expanded ? 0 : 1, ease(dt, 14));

      // 마우스가 지나온 길을 먼저 반영한다. 쓸어낸 자리가 바로 그 프레임에 바뀐다
      if (p.path.length) {
        if (this.cut) p.path = p.path.filter((s) => !this.behind(s.x1 + this.rect.left, s.y1 + this.rect.top));
        if (!this.drag) for (const L of this.layers) if (L.sweep) for (const s of p.path) L.sweep(s);
        if (!this.drag) for (const s of p.path) this.water.sweep(s);
        p.path.length = 0;
      }
      const n = Math.max(1, Math.ceil(dt * 120 - 0.2));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        this.time += h;
        this.umb?.step(h); // 우산을 먼저 옮겨야 비와 눈이 그 순간의 그늘을 안다
        for (const L of this.layers) if (L !== this.umb) L.step?.(h);
        this.water.step(h);
      }
      for (const L of this.layers) L.frame?.(dt);
      if (!this.drag) this.aim();
      this.draw();
    }

    draw() {
      const { ctx: c, view: v, dpr: k } = this;
      // 그릴 것이 없는 장면(가만히 있는 안개 등)에서는 그림판을 아예 건드리지 않는다
      const quiet = this.water.idle() && this.layers.every((L) => L.idle?.());
      if (quiet && this.blank) return;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.blank = quiet;
      if (quiet) return;
      c.setTransform(k, 0, 0, k, -v.l * k, -v.t * k);
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = 'high';
      c.save(); // 검색창 뒤에 있는 것들
      c.beginPath();
      c.rect(v.l, v.t, v.r - v.l, v.b - v.t);
      this.trace(c);
      c.clip('evenodd');
      for (const L of this.layers) L.back?.(c);
      c.restore();
      for (const L of this.layers) L.mid?.(c);
      this.water.draw(c);
      for (const L of this.layers) L.front?.(c);
      this.hideBelow(c);
    }

    /** 검색어 제안 목록이 펼쳐지면 그 자리의 그림을 지운다 */
    hideBelow(c) {
      if (this.below > 0.99) return;
      const v = this.view;
      c.save();
      c.globalCompositeOperation = 'destination-out';
      c.fillStyle = `rgba(0,0,0,${1 - this.below})`;
      const d = this.list;
      if (d) {
        c.beginPath();
        c.roundRect(d.x - 2, Math.max(this.H, d.y), d.w + 4, d.h + 4, 14);
        c.fill();
      } else c.fillRect(v.l, this.H + 1, v.r - v.l, v.b - this.H);
      c.restore();
    }

    /* 날씨 바꾸기 */
    /** live면 보고 있는 동안 날씨가 바뀐 것이다. 있던 것은 그대로 두고 새 날씨를 처음부터 쌓는다 */
    set(wx, saved, away = 0, live = false) {
      this.wx = wx;
      this.left = !!saved?.snow?.balls?.length || !!saved?.snow?.bank?.floor?.some((v) => v > 1); // 앞선 날씨의 눈이 남아 있다
      this.survey(this.rect);
      this.left = false;
      this.away = away; // 마지막으로 본 뒤로 지난 시간(초). 두고 간 눈덩이에 그만큼 눈이 더 쌓인다
      this.live = live;
      this.drag = null;
      const film = live && this.layers.find((L) => L.name === 'glass' && L.kind === 'dust');
      for (const L of this.layers) L.leave?.();
      this.umb = null;
      this.slant = 0;
      if (!live) {
        this.water.clear();
        this.water.restore(saved?.water);
      }
      this.layers = [];
      this.layers = N.compose(this, wx, saved || {});
      if (film && ['rain', 'storm', 'sleet'].includes(wx.kind)) this.sand?.wash(clamp((film.age || 0) / 20, 0.2, 1)); // 창에 낀 모래가 비에 씻겨 내려온다
      this.water.layout();
      this.blank = false;
    }

    /* 포인터 */
    /** 마우스 위치를 받아 '지나온 길'에 더한다. t는 밀리초 */
    feed(cx, cy, t) {
      const p = this.ptr;
      const x = cx - this.rect.left;
      const y = cy - this.rect.top;
      const gap = (t - p.t) / 1000;
      const tr = p.trail;
      if (gap > 0.16 || gap < 0 || p.x < -8e3) {
        tr.length = 0;
        p.vx = p.vy = 0;
      } else if (x !== p.x || y !== p.y) {
        while (tr.length > 1 && t - tr[0].t > 48) tr.shift();
        const o = tr[0];
        if (o && t - o.t > 3) {
          p.vx = ((x - o.x) / (t - o.t)) * 1000;
          p.vy = ((y - o.y) / (t - o.t)) * 1000;
        }
        if (p.path.length < 60) p.path.push({ x0: p.x, y0: p.y, x1: x, y1: y, vx: p.vx, vy: p.vy, dt: Math.max(gap, 0.001) });
        else Object.assign(p.path[p.path.length - 1], { x1: x, y1: y, vx: p.vx, vy: p.vy });
      }
      tr.push({ x, y, t });
      p.x = x;
      p.y = y;
      p.t = t;
      p.fresh = true;
    }
    bind() {
      this.ac = new AbortController();
      const o = { signal: this.ac.signal };
      const c = this.catcher;
      const move = (e) => {
        const list = e.getCoalescedEvents?.() || [];
        for (const q of list.length ? list : [e]) this.feed(q.clientX, q.clientY, q.timeStamp || e.timeStamp);
        const p = this.ptr;
        if (this.drag) {
          this.drag.far = Math.max(this.drag.far, Math.hypot(p.x - this.drag.x, p.y - this.drag.y));
          this.drag.layer.pull?.(this.drag, p);
        } else this.aim();
      };
      window.addEventListener('pointermove', move, { ...o, passive: true, capture: true });
      document.documentElement.addEventListener(
        'pointerleave',
        () => {
          if (!this.drag) this.ptr.x = this.ptr.y = -9e3;
        },
        o
      );

      /* 누르기. 날씨 물체 위에서 시작한 손길은 끝까지 무대가 갖고, 페이지에는 아무것도 넘기지 않는다 */
      const stop = (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      const near = (e, q, r) => q && Math.hypot(e.clientX - q.cx, e.clientY - q.cy) < r;
      // 페이지를 누르거나 자판을 치면 메뉴가 펼쳐질 수 있으니 잠시 촘촘히 살핀다
      const look = () => {
        this.gestureAt = performance.now();
        this.scanUntil = this.gestureAt + 1500;
      };
      window.addEventListener('keydown', look, { ...o, capture: true, passive: true });
      window.addEventListener('click', () => !this.mine && look(), { ...o, capture: true, passive: true });
      window.addEventListener('scroll', () => (this.scrollAt = performance.now()), { ...o, capture: true, passive: true });
      const begin = (e) => {
        const h = this.hit();
        if (!h) return false;
        this.drag = { ...h, x: this.ptr.x, y: this.ptr.y, at: performance.now(), far: 0, id: e.pointerId };
        c.style.pointerEvents = 'auto';
        this.net(true);
        try {
          c.setPointerCapture(e.pointerId);
        } catch {}
        h.layer.grab?.(this.drag, this.ptr);
        c.style.cursor = h.cursor === 'grab' ? 'grabbing' : h.cursor;
        return true;
      };
      const down = (e) => {
        if (!e.isTrusted && !this.opt.manual) return;
        if (this.drag) return stop(e);
        this.mine = false;
        if (e.button || !this.shown) return;
        this.feed(e.clientX, e.clientY, e.timeStamp);
        const now = performance.now();
        const last = this.last && now - this.last.at < 420 && !this.behind(e.clientX, e.clientY) ? this.last : null;
        // 두 번 누르기의 두 번째. 물체가 이미 자리를 옮겼어도 뒤의 페이지가 눌리지 않게 삼킨다
        if (last?.click && last.d.layer.twice && near(e, last, 26)) this.mine = true;
        else if (begin(e) || near(e, last, 26)) this.mine = true;
        if (this.mine) return stop(e);
        look(e);
        // 검색창을 누르면 날씨가 가볍게 반응한다 (사이트의 클릭은 그대로 둔다)
        const { x, y } = this.ptr;
        if (x > 0 && x < this.W && y > 0 && y < this.H) for (const L of this.layers) L.tap?.(x, y);
      };
      const end = (e) => {
        const d = this.drag;
        if (e.type === 'pointerup' && this.mine) setTimeout(() => !this.drag && (this.mine = false), 40); // click까지 받은 뒤 놓아 준다
        if (!d || e.pointerId !== d.id) return;
        this.drag = null;
        const now = performance.now();
        const click = e.type === 'pointerup' && d.far < 5 && now - d.at < 400;
        this.last = { d, click, at: now, cx: e.clientX, cy: e.clientY };
        if (click && d.layer.click?.(d, this.ptr)) d.layer.cancel?.(d);
        else d.layer.release?.(d, this.ptr, click);
        this.opt.onPlay?.();
        this.aim();
      };
      const w = { ...o, capture: true };
      window.addEventListener('pointerdown', down, w);
      window.addEventListener('pointerup', end, w);
      window.addEventListener('pointercancel', end, w);
      c.addEventListener('lostpointercapture', end, o);
      // 같은 손길에서 뒤따라오는 마우스 이벤트도 페이지로 새지 않게 한다. 입력 커서도 그대로 남는다
      for (const t of ['mousedown', 'mouseup', 'click', 'auxclick', 'dblclick', 'dragstart', 'selectstart'])
        window.addEventListener(
          t,
          (e) => {
            if (!this.mine || (t === 'click' && e.detail === 0)) return; // 자판으로 누른 단추는 통과
            stop(e);
            if (t === 'dblclick') this.last?.d.layer.twice?.(this.last.d, this.ptr);
          },
          w
        );
      c.addEventListener('contextmenu', stop, o);
      c.addEventListener(
        'wheel',
        (e) => {
          const h = this.drag || this.hit();
          if (h?.layer.wheel?.(h, e.deltaY)) stop(e);
        },
        { ...o, passive: false }
      );

      this.input?.addEventListener('input', () => this.typed(), o);
      // 시스템의 밝은/어두운 설정이 바뀌면 페이지 색을 다시 읽는다
      matchMedia('(prefers-color-scheme: dark)').addEventListener(
        'change',
        () => {
          for (const wait of [0, 150, 500]) setTimeout(() => this.alive && this.readTheme(), wait);
        },
        o
      );
    }
    hit() {
      if (!this.shown) return null;
      const { x, y } = this.ptr;
      const d = this.expanded && this.list;
      if (d && x > d.x && x < d.x + d.w && y > this.H && y < d.y + d.h) return null;
      if (this.behind(x + this.rect.left, y + this.rect.top)) return null; // 메뉴에 가려진 것은 눌리지 않는다
      for (let i = this.layers.length - 1; i >= 0; i--) {
        const h = this.layers[i].hit?.(x, y);
        // 우산과 눈(firm)은 눈에 보이는 대로 늘 먼저 눌린다
        if (h && (h.firm || !this.taken(x, y))) return { ...h, layer: this.layers[i] };
      }
      return null;
    }
    /** 해, 구름, 잎처럼 떠다니는 것은 그 자리의 링크나 버튼에 양보한다. 로고처럼 큰 바탕은 빼고 */
    taken(x, y) {
      return document.elementsFromPoint(this.rect.left + x, this.rect.top + y).some((e) => {
        if (e === this.host || this.box.contains(e)) return false;
        const k = e.closest?.('a,button,input,textarea,select,summary,[role=button],[role=link],iframe,video');
        if (!k) return false;
        if (this.busy) return true;
        const r = k.getBoundingClientRect();
        return !(r.width > 180 && r.height > 80);
      });
    }
    /** 누르는 것을 받는 투명한 막. 평소에는 마우스 둘레만, 끌 때만 무대 전체 */
    net(full) {
      const c = this.catcher.style;
      const v = this.view;
      if (full) {
        c.width = this.cw + 'px';
        c.height = this.ch + 'px';
        c.transform = 'none';
      } else {
        c.width = c.height = '48px';
        c.transform = `translate(${Math.round(this.ptr.x - v.l - 24)}px,${Math.round(this.ptr.y - v.t - 24)}px)`;
      }
    }
    aim() {
      const h = this.hit();
      const pe = h ? 'auto' : 'none';
      if (h) this.net(false);
      if (this.catcher.style.pointerEvents !== pe) this.catcher.style.pointerEvents = pe;
      if (h && this.catcher.style.cursor !== h.cursor) this.catcher.style.cursor = h.cursor;
    }

    /* 타자 */
    caretX() {
      const el = this.input;
      if (!el) return this.W / 2;
      if (!this.font || this.time - this.fontAt > 3) {
        const cs = getComputedStyle(el);
        this.font = cs.font || `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        this.pad = parseFloat(cs.paddingLeft) || 0;
        this.fontAt = this.time;
      }
      const c = this.ctx;
      c.save();
      c.font = this.font;
      const text = c.measureText(el.value || '').width;
      c.restore();
      const r = el.getBoundingClientRect();
      const x0 = r.left - this.rect.left + this.pad;
      return clamp(x0 + Math.min(text, r.width - this.pad * 2), 0, this.W);
    }
    typed() {
      if (!this.shown) return;
      const x = this.caretX();
      for (const L of this.layers) L.typed?.(x);
    }

    save() {
      const out = {};
      for (const L of this.layers) if (L.save) out[L.name] = L.save();
      out.water = this.water.save();
      return out;
    }

    destroy() {
      if (!this.alive) return;
      this.alive = false;
      cancelAnimationFrame(this.raf);
      for (const L of this.layers) L.leave?.();
      this.ac?.abort();
      this.host.remove();
      this.opt.onDestroy?.();
    }
  }

  /** 화면 위에서 튕기고 구르는 작은 물체(떨어진 별 등)의 공통 움직임. 닿은 세기를 돌려준다 */
  N.tumble = (st, b, dt, { bounce = 0.4, grip = 1.4, sink = 0.95 } = {}) => {
    const y0 = b.y + b.r * sink;
    b.vy += 1300 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.a = (b.a || 0) + (b.vx / Math.max(4, b.r)) * dt;
    const v = st.view;
    if (b.x < v.l + b.r) [b.x, b.vx] = [v.l + b.r, Math.abs(b.vx) * 0.5];
    if (b.x > v.r - b.r) [b.x, b.vx] = [v.r - b.r, -Math.abs(b.vx) * 0.5];
    if (b.vy <= 0) return 0;
    const hit = st.cross(b.x, y0 - 8, b.y + b.r * sink);
    if (!hit) return 0;
    const hard = b.vy;
    b.y = hit.y - b.r * sink;
    b.vy = hard > 90 ? -hard * bounce : 0;
    const slope = (hit.g.top(b.x + 3) - hit.g.top(b.x - 3)) / 6;
    if (Math.abs(slope) < 3) b.vx += slope * 900 * dt;
    b.vx *= Math.exp(-dt * grip);
    if (Math.abs(b.vx) < 3 && Math.abs(slope) < 0.05) b.vx = 0;
    return hard;
  };

  /** 마우스가 방금 지나온 길과 점 사이의 거리 */
  N.gap = (s, x, y) => {
    const dx = s.x1 - s.x0;
    const dy = s.y1 - s.y0;
    const l = dx * dx + dy * dy;
    const t = l ? clamp(((x - s.x0) * dx + (y - s.y0) * dy) / l, 0, 1) : 1;
    return Math.hypot(s.x0 + dx * t - x, s.y0 + dy * t - y);
  };

  /** 화면에 떠 있는 것들의 자리를 한꺼번에 옮긴다 */
  N.slide = (list, dx, dy) => {
    for (const q of list) {
      q.x += dx;
      q.y += dy;
    }
  };

  N.Stage = Stage;
})();

/* 페이지에서 검색창을 찾고, 검색한 뒤인지 살피고, 저장된 날씨를 엔진이 쓰는 장면 값으로 바꿉니다. */
(() => {
  'use strict';
  const N = (globalThis.NALSSI ??= {});
  if (N.findSearch) return;

  /* ── 검색창 찾기 ─────────────────────────────── */
  const INPUTS = [
    'textarea[name="q"]',
    'input[name="q"]',
    'input[name="query"]',
    'input[name="search_query"]',
    'input[type="search"]',
    '[role="search"] input:not([type="hidden"])',
    '[role="search"] textarea',
    'input[role="searchbox"], input[role="combobox"]',
    'input[name*="search" i], input[name*="keyword" i], input[id*="search" i]',
    'input[placeholder*="검색"], textarea[placeholder*="검색"], input[placeholder*="search" i]',
  ];
  const usable = (el) => {
    if (el.type && /hidden|checkbox|radio|submit|button|image|file|password/.test(el.type)) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 90 || r.height < 12 || r.right < 0 || r.left > innerWidth) return false;
    return el.checkVisibility ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : true;
  };

  const seen = (color) => {
    const m = color.match(/rgba?\(([^)]+)\)/);
    if (!m) return color !== 'transparent' && !/\/\s*0(\.0+)?%?\s*\)$/.test(color);
    const p = m[1].split(/[,/\s]+/).filter(Boolean);
    return p.length < 4 || parseFloat(p[3]) > 0.04;
  };
  /** 이 요소가 '눈에 보이는 상자'처럼 꾸며져 있는 정도 */
  const boxiness = (cs) => {
    let s = 0;
    const sides = ['Top', 'Right', 'Bottom', 'Left'].filter(
      (k) => parseFloat(cs[`border${k}Width`]) > 0 && cs[`border${k}Style`] !== 'none' && seen(cs[`border${k}Color`])
    ).length;
    if (sides >= 3) s += 3;
    if (cs.boxShadow && cs.boxShadow !== 'none') s += 2;
    if (seen(cs.backgroundColor)) s += 1.5;
    if (s && parseFloat(cs.borderTopLeftRadius) >= 5) s += 2;
    return s;
  };
  const findBox = (input) => {
    const own = input.getBoundingClientRect();
    let best = { el: input, score: boxiness(getComputedStyle(input)), pseudo: null };
    let el = input.parentElement;
    for (let i = 0; el && i < 10 && el !== document.body && el !== document.documentElement; i++, el = el.parentElement) {
      const r = el.getBoundingClientRect();
      if (r.height > Math.max(170, own.height + 60) || r.width > innerWidth * 0.97 || r.width > own.width * 2.6 + 160) break;
      if (r.width < own.width * 0.9 || r.height < 20) continue;
      const cs = getComputedStyle(el);
      let score = boxiness(cs);
      let pseudo = null;
      for (const p of ['::before', '::after']) {
        const ps = getComputedStyle(el, p);
        if (ps.content === 'none' || ps.content === 'normal' || ps.position !== 'absolute') continue;
        if (parseFloat(ps.width) < r.width * 0.9 || parseFloat(ps.height) < r.height * 0.8) continue;
        const k = boxiness(ps);
        if (k > score + 0.5) [score, pseudo] = [k, p];
      }
      if (score > 0 && score >= best.score) best = { el, score, pseudo };
    }
    if (best.score < 2 && best.el === input && input.parentElement) {
      const r = input.parentElement.getBoundingClientRect();
      if (r.height <= own.height + 24 && r.width <= own.width * 1.5) best.el = input.parentElement;
    }
    return best;
  };
  N.findSearch = () => {
    for (const q of INPUTS) {
      const list = [...document.querySelectorAll(q)].filter(usable);
      if (!list.length) continue;
      // 여러 개면 화면 위쪽의 넓은 것을 고른다
      const input = list
        .map((e) => ({ e, r: e.getBoundingClientRect() }))
        .sort((a, b) => b.r.width - Math.max(0, b.r.top) * 0.25 - (a.r.width - Math.max(0, a.r.top) * 0.25))[0].e;
      const { el, pseudo } = findBox(input);
      const r = el.getBoundingClientRect();
      if (r.width >= 150 && r.height >= 18) return { input, box: el, pseudo };
    }
    return null;
  };

  /* ── 검색한 뒤인지, 아직 아무것도 검색하지 않은 첫 화면인지 ── */
  const RESULTS = [
    [/(^|\.)google\.[a-z.]+$/, /^\/search/],
    [/(^|\.)bing\.com$/, /\/search/],
    [/^search\.naver\.com$/, /./],
    [/^search\.daum\.net$/, /./],
  ];
  const HOMES = [/(^|\.)google\.[a-z.]+$/, /(^|\.)bing\.com$/, /(^|\.)naver\.com$/, /(^|\.)daum\.net$/];
  N.pageKind = (box, at = location) => {
    for (const [host, path] of RESULTS) if (host.test(at.hostname) && path.test(at.pathname)) return 'results';
    const long = document.documentElement.scrollHeight > innerHeight * 1.3;
    const high = box.getBoundingClientRect().top + scrollY < 150;
    if (HOMES.some((h) => h.test(at.hostname))) return long || high ? 'portal' : 'home';
    // 직접 추가한 사이트: 주소에 검색어가 있거나 검색창이 머리말에 붙어 있으면 자리가 좁은 곳으로 본다
    const q = new URLSearchParams(at.search);
    const asked = ['q', 'query', 'search', 'search_query', 'keyword', 'k', 'wd', 'p'].some((k) => q.get(k)?.trim());
    return asked || high ? 'results' : long ? 'portal' : 'home';
  };

  /* ── 날씨 → 장면 ─────────────────────────────── */
  const minutes = (s) => s.split(':').reduce((a, b) => a * 60 + +b, 0);
  /** 지금(한국 시각)이 밤인지, 해·달이 하늘길을 얼마나 지났는지 */
  N.skyClock = (w, date = new Date()) => {
    const d = new Date(date.getTime() + 9 * 3600e3);
    const t = d.getUTCHours() * 60 + d.getUTCMinutes();
    const month = d.getUTCMonth() + 1;
    // 기상청 값이 없으면 계절에 따른 어림값
    const swing = Math.cos(((month - 6.7) / 12) * Math.PI * 2);
    const up = w?.sunrise ? minutes(w.sunrise) : 390 - swing * 75;
    const down = w?.sunset ? minutes(w.sunset) : 1115 + swing * 75;
    const night = t < up || t >= down;
    const long = 1440 - (down - up);
    return {
      night,
      prog: night ? ((t - down + 1440) % 1440) / long : (t - up) / (down - up),
      season: ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'][month - 1],
    };
  };
  /** 미리 보기로 고를 수 있는 날씨. 기온을 적지 않은 것은 지금 계절의 기온을 쓴다 */
  N.PRESETS = {
    snow: { name: '눈', wx: { kind: 'snow', level: 0.6, temp: -2, wind: 2, windX: 0.12 } },
    rain: { name: '비', wx: { kind: 'rain', level: 0.55, temp: 14, wind: 2, windX: 0.12 } },
    sleet: { name: '진눈깨비', wx: { kind: 'sleet', level: 0.55, temp: 1, wind: 2, windX: -0.1 } },
    storm: { name: '천둥번개', wx: { kind: 'storm', level: 0.85, temp: 20, wind: 5, windX: 0.3 } },
    day: { name: '맑은 낮', wx: { kind: 'clear', wind: 1, windX: 0 }, night: false },
    night: { name: '맑은 밤', wx: { kind: 'clear', wind: 1, windX: 0 }, night: true },
    cloudy: { name: '구름', wx: { kind: 'cloudy', wind: 2, windX: 0.15 } },
    fog: { name: '안개', wx: { kind: 'fog', level: 0.95, wind: 0.5, windX: 0.05 } },
    dust: { name: '황사', wx: { kind: 'dust', level: 0.85, wind: 4, windX: 0.35 } },
    wind: { name: '강풍', wx: { kind: 'clear', wind: 12, windX: 0.95 }, night: false },
    ice: { name: '한파', wx: { kind: 'clear', temp: -13, wind: 2, windX: 0.1 }, night: false },
  };
  const USUAL = { winter: 1, spring: 15, summer: 28, autumn: 16 };
  N.sceneOf = (weather, mode = 'auto') => {
    const sky = N.skyClock(weather);
    const preset = N.PRESETS[mode];
    if (preset) {
      const night = preset.night ?? sky.night;
      return { temp: USUAL[sky.season], ...preset.wx, night, season: sky.season, prog: night === sky.night ? sky.prog : 0.68 };
    }
    if (!weather) return null;
    const { kind, level, temp, wind, windX } = weather;
    return { kind, level, temp, wind, windX, ...sky };
  };
  /** "서울특별시 중구 명동" → "명동" */
  N.shortPlace = (name) => {
    const last = name.trim().split(/\s+/).pop();
    return last.replace(/^(서울|부산|대구|인천|대전|울산)(특별시|광역시)$/, '$1');
  };
  /** 받침에 맞는 조사 */
  N.josa = (w, a, b) => {
    const c = w.charCodeAt(w.length - 1) - 0xac00;
    return w + (c >= 0 && c < 11172 && c % 28 ? a : b);
  };
  /** 장면을 새로 꾸며야 할 만큼 달라졌는지 비교하는 값 */
  N.sceneKey = (s) =>
    s && [s.kind, s.night, Math.round((s.level ?? 0.5) * 5), Math.round((s.temp ?? 10) / 4), (s.wind ?? 0) >= 7, Math.round((s.windX ?? 0) * 3), s.season].join('|');
})();

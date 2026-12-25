/* 도구 모음의 아이콘을 누르면 나오는 설정창 */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  const $ = (id) => document.getElementById(id);
  const DEFAULTS = { on: true, mode: 'auto', place: { code: '', name: '서울특별시' }, via: 'unknown', results: true, newtab: true, off: [], extra: [] };
  const VIA = {
    device: '기기 위치로 찾았습니다',
    manual: '직접 고른 지역입니다',
    denied: '위치 권한이 꺼져 있어 서울로 보여 드립니다',
    abroad: '대한민국 밖이라 서울로 보여 드립니다',
    unknown: '위치를 알 수 없어 서울로 보여 드립니다',
  };
  let settings;
  let weather;
  let trouble;
  let tab = null;

  const ask = async (message) => {
    const r = await chrome.runtime.sendMessage(message);
    if (!r?.ok) throw new Error(r?.error || '확장 프로그램이 응답하지 않습니다');
    return r.value;
  };
  const set = (patch) => ask({ type: 'set', patch });
  const fine = (v) => (v <= 15 ? '좋음' : v <= 35 ? '보통' : v <= 75 ? '나쁨' : '매우 나쁨');

  function render() {
    const place = N.shortPlace(settings.place.name);
    const w = weather?.place.code === settings.place.code ? weather : null;
    if (w) {
      $('line').textContent = `${N.josa(place, '은', '는')} ${w.label}${w.temp === null ? '' : `, ${w.temp}℃`}`;
      const bits = [];
      if (w.feels !== null) bits.push(`체감 ${w.feels}℃`);
      if (w.hum !== null) bits.push(`습도 ${Math.round(w.hum)}%`);
      if (w.wind) bits.push(`${w.windDir ? w.windDir + '풍' : '바람'} ${w.wind}m/s`);
      if (w.pm25 !== null) bits.push(`초미세먼지 ${fine(w.pm25)}`);
      $('detail').textContent = bits.join(', ');
    } else {
      $('line').textContent = trouble ? '날씨를 아직 읽지 못했습니다' : `${place} 날씨를 읽는 중`;
      $('detail').textContent = '';
    }
    $('trouble').hidden = !trouble;
    if (trouble) $('trouble').textContent = `${trouble.text}. 인터넷 연결을 확인하고 새로 고침을 눌러 주세요.`;
    $('place').textContent = settings.place.name.replace(/^서울특별시$/, '서울');
    $('via').textContent = VIA[settings.via] || VIA.unknown;
    $('here').textContent = settings.via === 'manual' ? '기기 위치로' : '다시 찾기';
    $('source').textContent = w?.at ? `기상청 날씨누리, ${w.at.split(' ').pop()} 관측` : '기상청 날씨누리';
    for (const b of $('chips').children) b.setAttribute('aria-checked', String(b.dataset.mode === settings.mode));
    for (const k of ['on', 'results', 'newtab']) $(k).checked = settings[k];
    site();
  }
  const BUILT_IN = chrome.runtime.getManifest().content_scripts[0].matches.map((m) => m.split('/')[2]);
  function site() {
    const host = tab?.host;
    $('siteRow').hidden = !host;
    if (!host) return;
    const known = BUILT_IN.includes(host) || settings.extra.includes(host);
    $('siteName').textContent = known ? `${host}에서` : host;
    $('site').hidden = !known;
    $('site').checked = known && !settings.off.includes(host);
    $('site').disabled = !settings.on;
    $('add').hidden = known;
  }

  const chip = (mode, name) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.mode = mode;
    b.textContent = name;
    b.addEventListener('click', () => set({ mode }));
    return b;
  };
  $('chips').append(chip('auto', '지금 날씨 그대로'), ...Object.entries(N.PRESETS).map(([k, p]) => chip(k, p.name)));
  for (const k of ['on', 'results', 'newtab']) $(k).addEventListener('change', (e) => set({ [k]: e.target.checked }));
  $('site').addEventListener('change', (e) => {
    const { host } = tab;
    if (!e.target.checked && settings.extra.includes(host)) return ask({ type: 'removeSite', host });
    return ask({ type: 'siteOn', host, on: e.target.checked });
  });
  $('add').addEventListener('click', async () => {
    await chrome.storage.session.set({ pending: { host: tab.host, tabId: tab.id } });
    const yes = await chrome.permissions.request({ origins: [`*://${tab.host}/*`] }).catch(() => false);
    if (yes) await ask({ type: 'addSite', host: tab.host, tabId: tab.id });
  });
  const working = (button, message, label) => async () => {
    button.disabled = true;
    button.textContent = label;
    await ask(message).catch(() => {});
    button.disabled = false;
    button.textContent = button.id === 'again' ? '새로 고침' : '다시 찾기';
    render();
  };
  $('again').addEventListener('click', working($('again'), { type: 'refresh' }, '읽는 중'));
  $('here').addEventListener('click', working($('here'), { type: 'locate' }, '찾는 중'));

  /* 지역 직접 고르기 */
  const q = $('q');
  const list = $('list');
  let found = [];
  let at = -1;
  let turn = 0;
  let wait = 0;
  const finder = (on) => {
    $('finder').hidden = !on;
    $('pick').setAttribute('aria-expanded', String(on));
    if (on) q.focus();
    else {
      q.value = '';
      list.replaceChildren();
      found = [];
    }
  };
  $('pick').addEventListener('click', () => finder($('finder').hidden));
  const note = (text) => {
    found = [];
    const li = document.createElement('li');
    li.className = 'none';
    li.textContent = text;
    list.replaceChildren(li);
  };
  const mark = (i) => {
    at = i;
    [...list.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
    list.children[i]?.scrollIntoView({ block: 'nearest' });
  };
  const choose = (place) => {
    finder(false);
    return ask({ type: 'setPlace', place }).catch(() => {});
  };
  const look = async () => {
    const text = q.value.trim();
    const mine = ++turn;
    if (!text) return list.replaceChildren();
    try {
      const res = await ask({ type: 'search', q: text });
      if (mine !== turn) return;
      if (!res.length) return note(`‘${text}’에 맞는 동네가 없습니다`);
      found = res;
      list.replaceChildren(
        ...res.map((p, i) => {
          const li = document.createElement('li');
          li.setAttribute('role', 'option');
          li.textContent = p.name;
          li.addEventListener('click', () => choose(p));
          li.addEventListener('mousemove', () => at !== i && mark(i));
          return li;
        })
      );
      mark(0);
    } catch {
      if (mine === turn) note('기상청에 연결하지 못했습니다. 잠시 뒤 다시 입력해 주세요');
    }
  };
  q.addEventListener('input', () => {
    clearTimeout(wait);
    wait = setTimeout(look, 260);
  });
  q.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' && found.length) mark((at + 1) % found.length);
    else if (e.key === 'ArrowUp' && found.length) mark((at - 1 + found.length) % found.length);
    else if (e.key === 'Enter' && found[at]) choose(found[at]);
    else if (e.key === 'Escape') finder(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  (async () => {
    const all = await chrome.storage.local.get(['settings', 'weather', 'trouble']);
    settings = { ...DEFAULTS, ...all.settings };
    weather = all.weather || null;
    trouble = all.trouble || null;
    const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = t?.url ? new URL(t.url) : null;
    if (url && /^https?:$/.test(url.protocol)) tab = { id: t.id, host: url.hostname };
    render();
    ask({ type: 'ping' }).catch(() => {});
  })();
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local' || !settings) return;
    if (c.settings) settings = { ...DEFAULTS, ...c.settings.newValue };
    if (c.weather) weather = c.weather.newValue || null;
    if (c.trouble) trouble = c.trouble.newValue || null;
    if (c.settings || c.weather || c.trouble) render();
  });
})();

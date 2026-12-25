/* 기상청 날씨누리(www.weather.go.kr)에서 날씨를 읽어 옵니다. 인증키가 필요 없습니다.
 *
 * 세 곳을 함께 읽고, 하나가 막혀도 나머지로 판단합니다.
 *   1) 현재 날씨   : 동네별 기온·바람·습도·1시간 강수량, 일출·일몰, 미세먼지 (화면이 직접 쓰는 조각 HTML)
 *   2) 지상관측표 : 관측소별 '현재일기'(맑음, 박무, 안개, 약한비 …)
 *   3) 시간별 예보 : 하늘 상태, 강수 형태, 시간당 강수·적설 (RSS)
 */

const BASE = 'https://www.weather.go.kr';
const URLS = {
  now: (code) => `/w/wnuri-fct2021/main/current-weather.do?code=${code}&unit=m%2Fs`,
  stations: () => '/w/observation/land/city-obs.do',
  hourly: (code) => `/w/rss/dfs/hr1-forecast.do?zone=${code}`,
  search: (q) => `/w/renew2021/rest/main/place-search.do?query=${encodeURIComponent(q)}`,
  locate: (x, y, lat, lon) => `/w/rest/zone/find/dong.do?x=${x}&y=${y}&lat=${lat}&lon=${lon}&lang=kor`,
};

/** 위치를 알 수 없을 때 쓰는 기본 지역. 서울 한가운데(명동)의 관측값을 읽는다 */
export const SEOUL = { code: '1114055000', name: '서울특별시', lat: 37.557236, lon: 126.98789 };

const HOUR = 3600e3;
const KST = 9 * HOUR;

async function get(path, ms = 12000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(BASE + path, { signal: ctl.signal, credentials: 'omit', cache: 'no-store' });
    if (!r.ok) throw new Error(`기상청 응답 ${r.status}`);
    return await r.text();
  } finally {
    clearTimeout(timer);
  }
}

/* ── 글자만 뽑기 ─────────────────────────────── */
const NAMED = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", deg: '°', middot: '·' };
export function plain(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<img\b[^>]*\balt=(["'])(.*?)\1[^>]*>/gi, ' $2 ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m)
    .replace(/[\u2212\u2012\u2013]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}
const number = (text, re) => {
  const v = parseFloat(text.match(re)?.[1]);
  return Number.isFinite(v) ? v : null;
};

/* ── 1) 현재 날씨 ────────────────────────────── */
export function parseNow(html) {
  const t = plain(html);
  const temp = number(t, /기온\s*:?\s*(-?\d+(?:\.\d+)?)\s*℃/);
  if (temp === null) return null;
  const at = t.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*\(\s*[월화수목금토일]\s*\)\s*(\d{1,2}):(\d{2})/);
  return {
    temp,
    feels: number(t, /체감\s*\(?\s*(-?\d+(?:\.\d+)?)\s*℃/),
    hum: number(t, /습도\s*(\d+(?:\.\d+)?)\s*%/),
    wind: number(t, /바람\s*[가-힣]*\s*(\d+(?:\.\d+)?)\s*m\/s/),
    windDir: t.match(/바람\s*([동서남북]{1,3})\s*\d/)?.[1] ?? null,
    rain1h: number(t, /1시간\s*강수량\s*(\d+(?:\.\d+)?)\s*mm/),
    sunrise: t.match(/일출\s*(\d{1,2}:\d{2})/)?.[1] ?? null,
    sunset: t.match(/일몰\s*(\d{1,2}:\d{2})/)?.[1] ?? null,
    pm25: number(t, /초미세먼지\s*\(PM2\.5\)\s*(\d+)/),
    pm10: number(t, /(?:^|[^초])미세먼지\s*\(PM10\)\s*(\d+)/),
    at: at ? `${+at[1]}월 ${+at[2]}일 ${at[3].padStart(2, '0')}:${at[4]}` : null,
  };
}

/* ── 2) 지상관측표 ───────────────────────────── */
// 관측소 위치(위도, 경도). 내 동네에서 가장 가까운 곳을 고르는 데만 씁니다.
const STATIONS = {
  속초: [38.25, 128.56], 북춘천: [37.95, 127.75], 철원: [38.15, 127.3], 동두천: [37.9, 127.06], 파주: [37.89, 126.77],
  대관령: [37.68, 128.72], 춘천: [37.9, 127.74], 백령도: [37.97, 124.71], 북강릉: [37.8, 128.86], 강릉: [37.75, 128.89],
  동해: [37.51, 129.12], 서울: [37.57, 126.97], 인천: [37.48, 126.62], 원주: [37.34, 127.95], 울릉도: [37.48, 130.9],
  수원: [37.26, 126.98], 영월: [37.18, 128.46], 충주: [36.97, 127.95], 서산: [36.78, 126.49], 울진: [36.99, 129.41],
  청주: [36.64, 127.44], 대전: [36.37, 127.37], 추풍령: [36.22, 127.99], 안동: [36.57, 128.71], 상주: [36.41, 128.16],
  포항: [36.03, 129.38], 군산: [36.01, 126.76], 대구: [35.88, 128.65], 전주: [35.84, 127.12], 울산: [35.58, 129.33],
  창원: [35.17, 128.57], 광주: [35.17, 126.89], 부산: [35.1, 129.03], 통영: [34.85, 128.44], 목포: [34.82, 126.38],
  여수: [34.74, 127.74], 흑산도: [34.69, 125.45], 완도: [34.4, 126.7], 고창: [35.35, 126.6], 순천: [35.02, 127.37],
  홍성: [36.66, 126.69], 제주: [33.51, 126.53], 고산: [33.29, 126.16], 성산: [33.39, 126.88], 서귀포: [33.25, 126.57],
  진주: [35.16, 128.04], 강화: [37.71, 126.45], 양평: [37.49, 127.49], 이천: [37.26, 127.48], 인제: [38.06, 128.17],
  홍천: [37.68, 127.88], 태백: [37.17, 128.99], 정선군: [37.38, 128.65], 제천: [37.16, 128.19], 보은: [36.49, 127.73],
  천안: [36.76, 127.29], 보령: [36.33, 126.56], 부여: [36.27, 126.92], 금산: [36.11, 127.48], 세종: [36.49, 127.24],
  부안: [35.73, 126.72], 임실: [35.61, 127.29], 정읍: [35.56, 126.84], 남원: [35.42, 127.4], 장수: [35.66, 127.52],
  고창군: [35.43, 126.7], 영광군: [35.28, 126.48], 김해시: [35.23, 128.89], 순창군: [35.37, 127.13], 북창원: [35.23, 128.67],
  양산시: [35.31, 129.02], 보성군: [34.76, 127.21], 강진군: [34.63, 126.77], 장흥: [34.69, 126.92], 해남: [34.55, 126.57],
  고흥: [34.62, 127.28], 의령군: [35.32, 128.29], 함양군: [35.51, 127.75], 광양시: [34.94, 127.69], 진도군: [34.47, 126.26],
  봉화: [36.94, 128.91], 영주: [36.87, 128.52], 문경: [36.63, 128.15], 청송군: [36.44, 129.04], 영덕: [36.53, 129.41],
  의성: [36.36, 128.69], 구미: [36.13, 128.32], 영천: [35.98, 128.95], 경주시: [35.82, 129.2], 거창: [35.67, 127.91],
  합천: [35.57, 128.17], 밀양: [35.49, 128.74], 산청: [35.41, 127.88], 거제: [34.89, 128.6], 남해: [34.82, 127.93],
};

export function parseStations(html) {
  const list = [];
  for (const row of html.match(/<tr\b[\s\S]*?<\/tr>/gi) || []) {
    const cell = [...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => plain(m[1]));
    const name = cell[0]?.replace(/\s|\(.*?\)|\*/g, '');
    if (cell.length < 10 || !STATIONS[name]) continue;
    const n = (i) => {
      const v = parseFloat(cell[i]);
      return Number.isFinite(v) ? v : null;
    };
    list.push({ name, word: cell[1] || '', vis: n(2), cloud: n(3), temp: n(5), snow: n(9), lat: STATIONS[name][0], lon: STATIONS[name][1] });
  }
  return list;
}
const km = (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 111 * Math.cos((a.lat * Math.PI) / 180));
export function nearest(place, list, limit = 45) {
  return (list || [])
    .filter((s) => s.word)
    .map((s) => ({ ...s, km: km(place, s) }))
    .filter((s) => s.km <= limit)
    .sort((a, b) => a.km - b.km)[0];
}

/* ── 3) 시간별 예보 ──────────────────────────── */
export function parseHourly(xml) {
  const tm = xml.match(/<tm>\s*(\d{4})(\d{2})(\d{2})(\d{2})/);
  if (!tm) return null;
  const day0 = Date.UTC(+tm[1], +tm[2] - 1, +tm[3]) - KST;
  const list = [];
  for (const [, body] of xml.matchAll(/<data\b[^>]*>([\s\S]*?)<\/data>/g)) {
    const text = (tag) => body.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))?.[1].trim() ?? '';
    const n = (tag) => {
      const v = parseFloat(text(tag));
      return Number.isFinite(v) && v > -900 ? v : null;
    };
    const hour = n('hour');
    if (hour === null) continue;
    list.push({
      at: day0 + (n('day') || 0) * 24 * HOUR + hour * HOUR, // 24시는 다음 날 0시와 같다
      day: n('day') || 0,
      hour,
      temp: n('temp'),
      max: n('tmx'),
      min: n('tmn'),
      sky: n('sky'),
      pty: n('pty') || 0,
      word: text('wfKor'),
      rain: n('pcp') || 0,
      snow: n('sno') || 0,
      pop: n('pop'),
      hum: n('reh'),
      wind: n('ws'),
      windDir: text('wdKor') || null,
    });
  }
  return list.length ? list : null;
}

/* ── 판단: 지금 검색창에 어떤 날씨를 띄울까 ───── */
const DEG = {
  북: 0, 북북동: 22.5, 북동: 45, 동북동: 67.5, 동: 90, 동남동: 112.5, 남동: 135, 남남동: 157.5,
  남: 180, 남남서: 202.5, 남서: 225, 서남서: 247.5, 서: 270, 서북서: 292.5, 북서: 315, 북북서: 337.5,
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round2 = (v) => Math.round(v * 100) / 100;

/** 기상청 표현을 장면 종류로 옮긴다. 해당 없으면 null */
export function readWord(raw) {
  const w = (raw || '').replace(/\s/g, '');
  if (!w) return null;
  const over = /끝|그침|그친/.test(w); // "약한비 끝남"처럼 이미 그친 경우
  if (!over) {
    if (/뇌|천둥|번개/.test(w)) return { kind: 'storm', label: '천둥번개' };
    if (/진눈깨비|비\/?눈|눈\/?비/.test(w)) return { kind: 'sleet', label: '진눈깨비' };
    if (/눈|싸락|우박/.test(w)) return { kind: 'snow', label: '눈' };
    if (/소나기/.test(w)) return { kind: 'rain', label: '소나기' };
    if (/비|빗방울/.test(w)) return { kind: 'rain', label: /이슬비|안개비/.test(w) ? '이슬비' : '비' };
  }
  if (/안개/.test(w)) return { kind: 'fog', label: '안개' };
  if (/황사/.test(w)) return { kind: 'dust', label: '황사' };
  if (/박무/.test(w)) return { kind: 'mist', label: '박무' };
  if (/연무/.test(w)) return { kind: 'dust', label: '연무' };
  if (/맑음|구름조금/.test(w)) return { kind: 'clear', label: '맑음' };
  if (/구름많음/.test(w)) return { kind: 'cloudy', label: '구름많음' };
  if (/흐림|흐리/.test(w)) return { kind: 'overcast', label: '흐림' };
  return null;
}
const WET = ['rain', 'snow', 'sleet', 'storm'];

export function decide({ now, station, hourly, place, time = Date.now() }) {
  const slots = (hourly || []).filter((s) => Math.abs(s.at - time) < 3 * HOUR);
  const slot = slots.sort((a, b) => Math.abs(a.at - time) - Math.abs(b.at - time))[0] || null;
  if (!now && !station && !slot) return null;

  const temp = now?.temp ?? station?.temp ?? slot?.temp ?? null;
  const seen = readWord(station?.word);
  const told = readWord(slot?.word) || (slot?.sky ? { 1: { kind: 'clear', label: '맑음' }, 3: { kind: 'cloudy', label: '구름많음' }, 4: { kind: 'overcast', label: '흐림' } }[slot.sky] : null);

  // 실제 관측 → 실측 강수량 → 예보 순서로 믿는다
  let pick;
  let basis;
  if (seen && WET.includes(seen.kind)) [pick, basis] = [seen, '관측'];
  else if (now?.rain1h > 0) {
    if (told && WET.includes(told.kind)) pick = told;
    else if (temp !== null && temp <= 0.3) pick = { kind: 'snow', label: '눈' };
    else if (temp !== null && temp <= 1.8) pick = { kind: 'sleet', label: '진눈깨비' };
    else pick = { kind: 'rain', label: '비' };
    basis = '관측';
  } else if (told && WET.includes(told.kind)) [pick, basis] = [told, '예보'];
  else if (seen) [pick, basis] = [seen, '관측'];
  else if (now?.pm10 > 150) [pick, basis] = [{ kind: 'dust', label: '미세먼지' }, '관측'];
  else [pick, basis] = [told || { kind: 'cloudy', label: '구름많음' }, '예보'];

  // 세기 0~1
  const mm = now?.rain1h || slot?.rain || 0;
  const cm = slot?.snow || 0;
  let level = 0.5;
  if (pick.kind === 'snow' || pick.kind === 'sleet') level = cm > 0 ? 0.36 + 0.25 * Math.log2(1 + cm) : 0.48;
  else if (pick.kind === 'rain' || pick.kind === 'storm') level = mm > 0 ? 0.32 + 0.17 * Math.log2(1 + mm) : pick.label === '이슬비' ? 0.25 : 0.42;
  else if (pick.kind === 'fog') level = station?.vis != null ? clamp(1.05 - station.vis * 0.2, 0.7, 1) : 0.9;
  else if (pick.kind === 'mist') level = station?.vis != null ? clamp(0.7 - station.vis * 0.05, 0.3, 0.65) : 0.45;
  else if (pick.kind === 'dust') level = pick.label === '연무' ? 0.3 : 0.85;
  if (/약한/.test(station?.word || '')) level *= 0.8;
  if (/강한/.test(station?.word || '')) level = Math.max(level, 0.85);

  const wind = now?.wind ?? slot?.wind ?? 0;
  const windDir = now?.windDir ?? slot?.windDir ?? null;
  const from = DEG[windDir];
  const today = (hourly || []).filter((s) => s.day === 0);
  const ahead = (hourly || []).find((s) => s.at > time + 0.5 * HOUR && s.at < time + 14 * HOUR && s.pty > 0);

  return {
    kind: pick.kind,
    label: pick.label,
    basis,
    level: round2(clamp(level, 0.2, 1)),
    temp,
    feels: now?.feels ?? null,
    hum: now?.hum ?? slot?.hum ?? null,
    wind,
    windDir,
    // 화면에서 바람이 부는 방향: 서풍이면 오른쪽(+)
    windX: from === undefined ? 0 : round2(-Math.sin((from * Math.PI) / 180) * clamp(wind / 11, 0, 1)),
    rain1h: now?.rain1h ?? null,
    pm10: now?.pm10 ?? null,
    pm25: now?.pm25 ?? null,
    max: today.find((s) => s.max !== null)?.max ?? null,
    min: today.find((s) => s.min !== null)?.min ?? null,
    sunrise: now?.sunrise ?? null,
    sunset: now?.sunset ?? null,
    ahead:
      ahead && !WET.includes(pick.kind)
        ? { word: readWord(ahead.word)?.label || ahead.word, hour: new Date(ahead.at + KST).getUTCHours(), tomorrow: new Date(ahead.at + KST).getUTCDate() !== new Date(time + KST).getUTCDate() }
        : null,
    station: station ? { name: station.name, word: station.word } : null,
    place: { code: place.code, name: place.name },
    at: now?.at ?? null,
    fetched: time,
  };
}

/* ── 바깥에서 쓰는 함수 ──────────────────────── */
export async function getWeather(place) {
  const [a, b, c] = await Promise.allSettled([
    get(URLS.now(place.code)).then(parseNow),
    get(URLS.stations()).then(parseStations),
    get(URLS.hourly(place.code)).then(parseHourly),
  ]);
  const wx = decide({
    now: a.value ?? null,
    station: nearest(place, b.value) ?? null,
    hourly: c.value ?? null,
    place,
  });
  if (!wx) throw new Error(a.reason?.name === 'AbortError' ? '기상청 응답이 늦습니다' : '기상청에서 날씨를 읽지 못했습니다');
  return wx;
}

export async function searchPlace(query) {
  const q = query.trim();
  if (!q) return [];
  const list = JSON.parse(await get(URLS.search(q)));
  return list
    .filter((p) => p.dongCode)
    .map((p) => ({ code: String(p.dongCode), name: p.address || p.title, lat: +p.latitude, lon: +p.longitude }));
}

/** 위도·경도 → 기상청 5km 격자 (람베르트 정각원추도법) */
export function toGrid(lat, lon) {
  const R = 6371.00877 / 5;
  const rad = Math.PI / 180;
  const [s1, s2, olon, olat] = [30 * rad, 60 * rad, 126 * rad, 38 * rad];
  const t = (a) => Math.tan(Math.PI / 4 + a / 2);
  const sn = Math.log(Math.cos(s1) / Math.cos(s2)) / Math.log(t(s2) / t(s1));
  const sf = (Math.pow(t(s1), sn) * Math.cos(s1)) / sn;
  const ro = (R * sf) / Math.pow(t(olat), sn);
  const ra = (R * sf) / Math.pow(t(lat * rad), sn);
  let th = lon * rad - olon;
  if (th > Math.PI) th -= 2 * Math.PI;
  if (th < -Math.PI) th += 2 * Math.PI;
  th *= sn;
  return { x: Math.floor(ra * Math.sin(th) + 43 + 0.5), y: Math.floor(ro - ra * Math.cos(th) + 136 + 0.5) };
}

/** 위도·경도의 동네. 대한민국 밖이면 null
 *  기상청은 후쿠오카 좌표에도 가장 가까운 부산 동네를 돌려주므로, 거리까지 확인한다. */
export async function findDong(lat, lon) {
  if (lat < 32.8 || lat > 38.7 || lon < 124 || lon > 132) return null;
  const { x, y } = toGrid(lat, lon);
  const [p] = JSON.parse(await get(URLS.locate(x, y, lat.toFixed(4), lon.toFixed(4))));
  if (!p || km({ lat, lon }, { lat: +p.lat, lon: +p.lon }) > 25) return null;
  return { code: String(p.code), name: p.name, lat: +p.lat, lon: +p.lon };
}

/* 백그라운드: 기상청 날씨를 주기적으로 읽어 저장하고, 새 탭과 사이트 목록을 관리합니다.
 * 도구 모음 아이콘은 날씨에 따라 바뀌지 않습니다. */
import { SEOUL, findDong, getWeather, searchPlace } from './kma.js';

const EVERY = 20; // 분
const STALE = 12 * 60e3; // 검색 페이지를 열었을 때 이보다 오래됐으면 새로 읽는다
const LOOK = 30 * 60e3; // 기기 위치를 다시 확인하는 간격
const HOME = 'https://www.google.com/';
/* via: device 기기 위치 | manual 직접 고름 | denied 거부됨 | abroad 외국 | unknown 알 수 없음 (뒤의 셋은 서울)
 * newtab: 새 탭을 실제 구글 첫 화면으로 연다 */
const DEFAULTS = { on: true, mode: 'auto', place: SEOUL, via: 'unknown', results: true, newtab: true, off: [], extra: [] };

const { content_scripts: BUILT_IN } = chrome.runtime.getManifest();

async function settings() {
  const { settings: s } = await chrome.storage.local.get('settings');
  return { ...DEFAULTS, ...s };
}
let line = Promise.resolve();
/** 설정 바꾸기. 연달아 눌러도 앞의 변경이 사라지지 않도록 차례로 처리한다 */
function change(patch) {
  line = line
    .catch(() => {})
    .then(async () => {
      const now = await settings();
      const next = { ...now, ...(typeof patch === 'function' ? patch(now) : patch) };
      await chrome.storage.local.set({ settings: next });
      return next;
    });
  return line;
}

/* ── 기기 위치 ───────────────────────────────── */
let asked = null;
/** 보이지 않는 문서를 잠깐 열어 기기 위치를 묻는다 (서비스 워커에서는 직접 물을 수 없다) */
async function deviceSpot() {
  const url = 'geo/geo.html';
  const answer = new Promise((ok) => {
    asked = ok;
    setTimeout(() => ok({ code: 3 }), 16000);
  });
  try {
    if (!(await chrome.offscreen.hasDocument()))
      await chrome.offscreen.createDocument({ url, reasons: ['GEOLOCATION'], justification: '현재 위치의 기상청 날씨를 보여 주기 위해 기기 위치를 확인합니다.' });
    return await answer;
  } catch {
    return { code: 2 };
  } finally {
    asked = null;
    await chrome.offscreen.closeDocument().catch(() => {});
  }
}
let finding = null;
/** 기기 위치로 지역을 정한다. 거부되거나 외국이면 서울 */
function findPlace(force) {
  finding ??= (async () => {
    const s = await settings();
    if (s.via === 'manual' && !force) return;
    const spot = await deviceSpot();
    let next;
    if (spot.lat === undefined) {
      if (spot.code === 1) next = { place: SEOUL, via: 'denied' };
      else if (s.via === 'device') return; // 잠깐 못 찾은 것이면 마지막 위치를 유지
      else next = { place: SEOUL, via: 'unknown' };
    } else {
      try {
        const place = await findDong(spot.lat, spot.lon);
        next = place ? { place, via: 'device' } : { place: SEOUL, via: 'abroad' };
      } catch {
        if (s.via === 'device') return;
        next = { place: SEOUL, via: 'unknown' };
      }
    }
    await change((now) => (now.via === 'manual' && !force ? {} : next));
  })()
    .catch(() => {})
    .then(() => chrome.storage.local.set({ looked: Date.now() }))
    .finally(() => (finding = null));
  return finding;
}
async function findIfDue() {
  const { looked = 0 } = await chrome.storage.local.get('looked');
  if (Date.now() - looked > LOOK) await findPlace();
}

/* ── 날씨 읽기 ───────────────────────────────── */
let busy = null;
function refresh() {
  busy ??= (async () => {
    const { place } = await settings();
    try {
      const weather = await getWeather(place);
      const later = (await settings()).place;
      if (later.code !== place.code) return; // 읽는 사이에 지역이 바뀌었으면 버린다
      await chrome.storage.local.set({ weather, trouble: null });
    } catch (e) {
      await chrome.storage.local.set({ trouble: { text: e.message || '연결하지 못했습니다', at: Date.now() } });
    }
  })().finally(() => (busy = null));
  return busy;
}
async function refreshIfStale() {
  await findIfDue();
  const { place } = await settings();
  const { weather, trouble } = await chrome.storage.local.get(['weather', 'trouble']);
  const last = Math.max(weather?.fetched || 0, trouble ? trouble.at - STALE + 90e3 : 0); // 실패했다면 90초 뒤 다시
  if (weather?.place.code !== place.code || Date.now() - last > STALE) await refresh();
}

/* ── 새 탭 ───────────────────────────────────── */
/* 크롬의 기본 새 탭 화면에는 확장 프로그램이 들어갈 수 없다(크롬 139부터 예외 설정도 막힘).
 * 새 탭 화면을 바꿔치기하는 대신 실제 구글 첫 화면을 열고, 그 위에 날씨만 얹는다. */
const isBlank = (t) => ['chrome://newtab/', 'chrome://new-tab-page/'].includes(t?.pendingUrl || t?.url);
async function openHome(tab) {
  if (!isBlank(tab) || !navigator.onLine) return; // 인터넷이 끊겼으면 원래 새 탭을 그대로 둔다
  const { on, newtab } = await settings();
  if (!on || !newtab) return;
  const now = await chrome.tabs.get(tab.id).catch(() => null);
  if (isBlank(now)) await chrome.tabs.update(tab.id, { url: HOME }).catch(() => {});
}
chrome.tabs.onCreated.addListener(openHome);

/* ── 직접 추가한 사이트 ──────────────────────── */
async function syncExtra() {
  const { extra } = await settings();
  const old = await chrome.scripting.getRegisteredContentScripts();
  if (old.length) await chrome.scripting.unregisterContentScripts({ ids: old.map((o) => o.id) });
  const [{ js }] = BUILT_IN;
  const list = [];
  for (const host of extra) {
    const origins = [`*://${host}/*`];
    if (await chrome.permissions.contains({ origins })) list.push({ id: `extra-${host}`, matches: origins, js, runAt: 'document_idle' });
  }
  if (list.length) await chrome.scripting.registerContentScripts(list);
}
async function inject(tabId) {
  const [{ js }] = BUILT_IN;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: js });
  } catch {
    /* 크롬 내부 페이지처럼 접근할 수 없는 탭 */
  }
}
/** 설치 직후: 이미 열려 있던 검색 페이지에도 바로 적용 */
async function injectOpenTabs() {
  const { extra } = await settings();
  const tabs = await chrome.tabs.query({ url: [...BUILT_IN[0].matches, ...extra.map((h) => `*://${h}/*`)] });
  await Promise.all(tabs.map((t) => inject(t.id)));
}

/* ── 이벤트 ──────────────────────────────────── */
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await change({});
  await chrome.alarms.create('kma', { periodInMinutes: EVERY });
  await syncExtra().catch(() => {});
  if (reason === 'install') chrome.tabs.create({ url: HOME });
  await findPlace();
  await refresh();
  await injectOpenTabs();
});
chrome.runtime.onStartup.addListener(async () => {
  await chrome.alarms.create('kma', { periodInMinutes: EVERY });
  chrome.tabs.query({ active: true }).then((tabs) => tabs.forEach(openHome)); // 크롬을 켤 때 함께 열린 새 탭
  await findPlace();
  await refreshIfStale();
});
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'kma') findIfDue().then(refresh);
});
// 권한 창이 뜨면 팝업이 닫히는 환경이 있어, 사이트 추가는 여기서 마무리한다
chrome.permissions.onAdded.addListener(async () => {
  const { pending } = await chrome.storage.session.get('pending');
  if (pending) await addSite(pending.host, pending.tabId);
});
async function addSite(host, tabId) {
  if (!(await chrome.permissions.contains({ origins: [`*://${host}/*`] }))) return false;
  await chrome.storage.session.remove('pending');
  await change((s) => ({ extra: [...new Set([...s.extra, host])], off: s.off.filter((h) => h !== host) }));
  await syncExtra();
  if (tabId) await inject(tabId);
  return true;
}

const HANDLERS = {
  ping: refreshIfStale,
  refresh,
  search: ({ q }) => searchPlace(q),
  async setPlace({ place }) {
    await change({ place, via: 'manual' });
    if (busy) await busy;
    await refresh();
  },
  /** '기기 위치로 찾기' 버튼 */
  async locate() {
    await findPlace(true);
    if (busy) await busy;
    await refresh();
    return (await settings()).via;
  },
  set: ({ patch }) => change(patch),
  siteOn: ({ host, on }) => change((s) => ({ off: on ? s.off.filter((h) => h !== host) : [...new Set([...s.off, host])] })),
  addSite: ({ host, tabId }) => addSite(host, tabId),
  async removeSite({ host }) {
    await change((s) => ({ extra: s.extra.filter((h) => h !== host) }));
    await syncExtra();
    await chrome.permissions.remove({ origins: [`*://${host}/*`] }).catch(() => {});
  },
};
chrome.runtime.onMessage.addListener((m, _from, reply) => {
  if (m?.type === 'spot') {
    asked?.(m.spot);
    return false;
  }
  const run = HANDLERS[m?.type];
  if (!run) return false;
  Promise.resolve(run(m))
    .then((value) => reply({ ok: true, value }))
    .catch((e) => reply({ ok: false, error: e.message || String(e) }));
  return true;
});

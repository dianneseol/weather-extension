/* 검색 페이지에서 실행: 검색창을 찾아 날씨 무대를 얹고, 날씨나 설정이 바뀌면 따라 바꿉니다.
 * 페이지의 글자, 색, 크기는 바꾸지 않습니다. */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N?.Stage || N.running) return;
  N.running = true;

  const site = location.hostname;
  const KEEP = 40 * 60e3; // 눈사람·우산을 다음 첫 화면까지 기억하는 시간
  const DEFAULTS = { on: true, mode: 'auto', results: true, off: [], extra: [] };
  let settings = null;
  let weather = null;
  let play = null;
  let stage = null;
  let key = null;
  let timer = 0;
  let tries = 0;

  const alive = () => {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  };
  const shutdown = () => {
    clearTimeout(timer);
    stage?.destroy();
    stage = null;
    N.running = false;
  };

  /* 눈덩이·우산·화면에 낀 정도를 다음에 여는 첫 화면에서 이어 가기 */
  const remember = () => {
    if (!stage?.alive || !alive()) return;
    // 지금 날씨에 없는 것(접어 둔 우산, 밤의 별 등)은 전에 적어 둔 것을 그대로 둔다
    play = { v: 5, at: Date.now(), data: { ...recall(), ...stage.save() } };
    chrome.storage.local.set({ play }).catch(() => {});
  };
  /** 날씨가 바뀌었어도 눈사람, 낙엽, 모래, 우산은 이어진다. 어떻게 남을지는 scene.js가 정한다 */
  const recall = () => {
    if (play?.v !== 5 || Date.now() - play.at > KEEP) return null;
    const { glass, ...rest } = play.data; // 모서리의 김과 모래는 새 페이지마다 처음부터 천천히 낀다
    return rest;
  };
  const away = () => (play ? (Date.now() - play.at) / 1000 : 0);

  const update = () => {
    if (!alive()) return shutdown(); // 확장 프로그램이 갱신되면 옛 스크립트는 물러난다
    if (!settings) return;
    const scene = settings.on && !settings.off.includes(site) ? N.sceneOf(weather, settings.mode) : null;
    let target = scene && !document.fullscreenElement ? N.findSearch() : null;
    const kind = target && N.pageKind(target.box);
    const still = kind === 'results'; // 검색한 뒤에는 검색바만 건드리지 않는다. 바닥의 눈과 우산은 그대로 쓸 수 있다
    if (still && !settings.results) target = null;
    if (!target) {
      if (stage) {
        remember();
        stage.destroy();
        stage = null;
      }
      return;
    }
    const next = N.sceneKey(scene);
    const busy = kind !== 'home';
    if (!stage?.alive || stage.box !== target.box || stage.input !== target.input || stage.still !== still || stage.busy !== busy) {
      const same = !!stage?.alive;
      const saved = same ? stage.save() : recall();
      if (!same) remember();
      stage?.destroy();
      stage = new N.Stage(target.box, target.input, { pseudo: target.pseudo, still, busy, onPlay: remember });
      stage.set(scene, saved, same ? 0 : away());
      key = next;
    } else if (key !== next) {
      // 보고 있는 동안 날씨가 바뀌었다: 있던 것은 두고 새 날씨만 얹는다
      stage.set(scene, { ...recall(), ...stage.save() }, 0, true);
      key = next;
    }
  };
  /** 검색창이 늦게 나타나는 페이지 대비: 처음 3초는 촘촘히, 그 뒤로는 1초마다 살핀다 */
  const watch = () => {
    update();
    timer = setTimeout(watch, !stage && ++tries < 30 ? 100 : 1000);
  };

  chrome.storage.local.get(['settings', 'weather', 'play']).then((all) => {
    settings = { ...DEFAULTS, ...all.settings };
    weather = all.weather || null;
    play = all.play || null;
    watch();
    chrome.runtime.sendMessage({ type: 'ping' }).catch(() => {});
  });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== 'local') return;
    if (c.settings) settings = { ...DEFAULTS, ...c.settings.newValue };
    if (c.weather) weather = c.weather.newValue;
    if (c.settings || c.weather) update();
  });
  window.addEventListener('pagehide', remember);
  document.addEventListener('visibilitychange', () => document.hidden && remember());
  document.addEventListener('fullscreenchange', update);
})();

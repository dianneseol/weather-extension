/* 날씨 검색창 엔진 — 날씨마다 무대에 올릴 것을 정한다 */
(() => {
  'use strict';
  const N = globalThis.NALSSI;
  if (!N || N.compose) return;

  const WET = ['rain', 'storm', 'sleet'];
  const CLEAR = ['clear', 'cloudy', 'overcast'];

  /**
   * wx = {
   *   kind: snow | sleet | rain | storm | clear | cloudy | overcast | fog | mist | dust,
   *   night, level(0~1), temp(℃), wind(m/s), windX(-1~1, 오른쪽이 +), season, prog(해·달이 지나온 비율)
   * }
   */
  N.compose = (st, wx, saved) => {
    const L = [];
    const { kind, temp = 10 } = wx;
    const falling = kind === 'snow' || WET.includes(kind);
    // 펴 둔 우산은 날씨가 개어도 접기 전까지 그 자리에 남는다
    const umb = falling || ['up', 'free'].includes(saved.umb?.mode) ? new N.Umbrella(st, wx, saved.umb) : null;
    st.umb = umb;
    const wet = (st.raining = WET.includes(kind));

    // 앞선 날씨가 남긴 것: 모래가 맨 밑에 깔리고, 그 위에 잎, 그 위에 눈
    const full = (list, k) => list?.some((v) => v > k);
    const { sand, leaves, snow } = saved;
    const leafy = CLEAR.includes(kind) && ((wx.wind ?? 0) >= 7 || (kind === 'clear' && wx.season === 'autumn' && !wx.night));
    if (kind !== 'dust' && (full(sand?.bank?.floor, 1) || full(sand?.bank?.bar, 1) || sand?.film)) L.push(new N.Sand(st, wx, sand, { rest: true, wet }));
    if (!leafy && leaves?.list?.length) L.push(new N.Leaves(st, wx, leaves, { rest: true, wet }));
    if (kind !== 'snow' && kind !== 'sleet' && (snow?.balls?.length || full(snow?.bank?.floor, 1) || full(snow?.bank?.bar, 1))) L.push(new N.Snow(st, { ...wx, rest: true, wet }, snow));
    switch (kind) {
      case 'snow':
        L.push(new N.Snow(st, wx, saved.snow));
        break;
      case 'sleet':
        L.push(new N.Snow(st, { ...wx, slush: true }, saved.snow), new N.Rain(st, { ...wx, slush: true, level: (wx.level ?? 0.4) * 0.5 }));
        break;
      case 'rain':
        L.push(new N.Rain(st, wx));
        break;
      case 'storm':
        L.push(new N.Clouds(st, wx));
        L.push(new N.Rain(st, { ...wx, level: Math.max(0.7, wx.level ?? 0.8) }));
        break;
      case 'dust':
        L.push(new N.Sand(st, wx, saved.sand));
        L.push(new N.Glass(st, 'dust', wx, saved.glass));
        break;
      case 'fog':
      case 'mist':
        L.push(new N.Glass(st, 'fog', wx, saved.glass));
        break;
      case 'cloudy':
      case 'overcast':
        L.push(new N.Clouds(st, wx));
        break;
      default:
        L.push(wx.night ? new N.Night(st, wx, saved.night) : new N.Sun(st, wx, saved.sun));
    }
    if (CLEAR.includes(kind)) {
      if (temp <= -4) L.push(new N.Icicles(st, wx), new N.Glass(st, 'frost', { ...wx, level: Math.min(1, 0.3 - temp / 18) }, saved.glass));
      if (leafy) L.push(new N.Leaves(st, wx, saved.leaves));
    }
    if (umb) L.push(umb);
    return L;
  };
})();

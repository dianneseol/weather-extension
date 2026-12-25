/* 백그라운드가 잠깐 여는 보이지 않는 문서: 기기 위치를 한 번 묻고 결과만 돌려준다 */
const send = (spot) => chrome.runtime.sendMessage({ type: 'spot', spot }).catch(() => {});
navigator.geolocation.getCurrentPosition(
  ({ coords }) => send({ lat: coords.latitude, lon: coords.longitude }),
  (e) => send({ code: e.code }), // 1 거부, 2 알 수 없음, 3 시간 초과
  { timeout: 14000, maximumAge: 10 * 60e3 }
);

import React from './vendor/react.js';
import { createRoot } from './vendor/react-dom-client.js';
import App from './App.js';

// GitHub Pages 등 정적 호스팅에서 바로 실행되는 엔트리
const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(/*#__PURE__*/React.createElement(App, null));
}

// 로드 실패를 "빈 화면" 대신 안내로 보여준다.
window.addEventListener('error', event => {
  const el = document.getElementById('boot-status');
  if (el) {
    el.textContent = `화면을 불러오지 못했습니다: ${event.message || '알 수 없는 오류'}`;
    el.style.color = '#F87171';
  }
});
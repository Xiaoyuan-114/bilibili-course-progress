(() => {
  'use strict';

  function send() {
    try {
      const state = window.__INITIAL_STATE__;
      const videoData = state && state.videoData;
      if (!videoData || !Array.isArray(videoData.pages) || videoData.pages.length === 0) return;
      const payload = {
        bvid: videoData.bvid || null,
        aid: videoData.aid || null,
        pages: videoData.pages.map((pg) => ({
          page: pg.page,
          cid: pg.cid,
          duration: pg.duration,
          part: pg.part,
        })),
      };
      document.dispatchEvent(new CustomEvent('bcp:pages', { detail: JSON.stringify(payload) }));
    } catch {
    }
  }

  document.addEventListener('bcp:request-pages', send);

  let tries = 0;
  const timer = window.setInterval(() => {
    send();
    tries += 1;
    if (tries >= 10) window.clearInterval(timer);
  }, 500);

  window.addEventListener('load', send);
})();

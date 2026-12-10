'use strict';

const cache = new Map();
const CACHE_TTL = 10 * 60 * 1000;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== 'bcp:fetch-pages') return;

  const key = message.bvid || 'av' + message.aid;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL) {
    sendResponse({ ok: true, pages: hit.pages });
    return;
  }

  const query = message.bvid
    ? 'bvid=' + encodeURIComponent(message.bvid)
    : 'aid=' + encodeURIComponent(message.aid);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  fetch('https://api.bilibili.com/x/player/pagelist?' + query, {
    credentials: 'omit',
    signal: controller.signal,
  })
    .then((res) => res.json())
    .then((json) => {
      if (!json || json.code !== 0 || !Array.isArray(json.data)) {
        sendResponse({ ok: false, code: json && json.code });
        return;
      }
      const pages = json.data.map((pg) => ({
        page: pg.page,
        cid: pg.cid,
        duration: pg.duration,
        part: pg.part,
      }));
      cache.set(key, { at: Date.now(), pages });
      sendResponse({ ok: true, pages });
    })
    .catch((err) => sendResponse({ ok: false, error: String(err) }))
    .finally(() => clearTimeout(timer));

  return true;
});

(() => {
  'use strict';

  // 过早插入会破坏 B 站窄窗口下的网页全屏初始化
  const uiReadyAt = Date.now() + 2500;

  const ROOT_ID = 'bcp-progress-root';
  const EVT_REQUEST = 'bcp:request-pages';
  const EVT_PAGES = 'bcp:pages';

  const state = {
    bvid: null,
    aid: null,
    pages: null,
    currentP: 1,
    loadingKey: null,
    video: null,
  };

  function parseLocation() {
    const m = location.pathname.match(/\/video\/(BV[0-9A-Za-z]+|av\d+)/i);
    if (!m) return null;
    const id = m[1];
    const isAv = id.slice(0, 2).toLowerCase() === 'av';
    const pRaw = parseInt(new URLSearchParams(location.search).get('p') || '1', 10);
    return {
      bvid: isAv ? null : id,
      aid: isAv ? parseInt(id.slice(2), 10) : null,
      p: Number.isFinite(pRaw) && pRaw > 0 ? pRaw : 1,
    };
  }

  function keyOf(info) {
    return info.bvid || 'av' + info.aid;
  }

  function normalizePages(list) {
    return list
      .map((pg) => ({
        page: pg.page,
        cid: pg.cid,
        duration: Number.isFinite(pg.duration) && pg.duration > 0 ? pg.duration : 0,
        part: pg.part || '',
      }))
      .sort((a, b) => a.page - b.page);
  }

  function applyPages(payload) {
    if (!payload || !Array.isArray(payload.pages) || payload.pages.length === 0) return false;
    state.pages = normalizePages(payload.pages);
    if (payload.bvid) state.bvid = payload.bvid;
    if (payload.aid) state.aid = payload.aid;
    return true;
  }

  function fetchPagesFromBackground(info) {
    return new Promise((resolve) => {
      const message = { type: 'bcp:fetch-pages' };
      if (info.bvid) message.bvid = info.bvid;
      else message.aid = info.aid;
      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (chrome.runtime.lastError || !response || !response.ok || !Array.isArray(response.pages)) {
            resolve(null);
            return;
          }
          resolve(response.pages);
        });
      } catch {
        resolve(null);
      }
    });
  }

  let lastAttemptKey = '';
  let lastAttemptAt = 0;

  function loadPages(info) {
    const key = keyOf(info);
    if (state.loadingKey === key) return;
    const now = Date.now();
    if (key === lastAttemptKey && now - lastAttemptAt < 3000) return;
    state.loadingKey = key;
    lastAttemptKey = key;
    lastAttemptAt = now;
    document.dispatchEvent(new Event(EVT_REQUEST));
    window.setTimeout(async () => {
      const infoNow = parseLocation();
      if (!infoNow || keyOf(infoNow) !== key) {
        state.loadingKey = null;
        return;
      }
      if (state.pages && state.bvid === infoNow.bvid) {
        state.loadingKey = null;
        return;
      }
      const pages = await fetchPagesFromBackground(infoNow);
      state.loadingKey = null;
      if (pages && pages.length > 0) {
        applyPages({ bvid: infoNow.bvid, aid: infoNow.aid, pages });
        ensureUi();
        updateUi();
      }
    }, 600);
  }

  document.addEventListener(EVT_PAGES, (event) => {
    try {
      const payload = typeof event.detail === 'string' ? JSON.parse(event.detail) : event.detail;
      const info = parseLocation();
      if (!info || !payload) return;
      if (info.bvid && payload.bvid && payload.bvid !== info.bvid) return;
      if (!payload.pages || payload.pages.length === 0) return;
      if (state.pages && payload.bvid && state.bvid === payload.bvid) return;
      applyPages(payload);
      state.loadingKey = null;
      ensureUi();
      updateUi();
    } catch {
    }
  });

  function buildUi() {
    const root = document.createElement('div');
    root.id = ROOT_ID;
    root.className = 'bcp-progress';
    root.innerHTML = [
      '<div class="bcp-line">',
      '  <span class="bcp-label">总进度</span>',
      '  <span class="bcp-part" id="bcp-part"></span>',
      '  <span class="bcp-pct" id="bcp-total-pct">--</span>',
      '</div>',
      '<div class="bcp-bar"><div class="bcp-fill bcp-fill-total" id="bcp-total-fill"></div></div>',
      '<div class="bcp-line">',
      '  <span class="bcp-label">本P</span>',
      '  <span class="bcp-pct bcp-pct-cur" id="bcp-cur-pct">--</span>',
      '</div>',
      '<div class="bcp-bar bcp-bar-thin"><div class="bcp-fill bcp-fill-cur" id="bcp-cur-fill"></div></div>',
    ].join('');
    return root;
  }

  function insertPoint() {
    const podHeader = document.querySelector('.video-pod__header');
    if (podHeader && podHeader.parentElement) return { el: podHeader, before: false };
    const pod = document.querySelector('.video-pod');
    if (pod) return { el: pod, before: true };
    const sectionsHead =
      document.querySelector('.video-sections-head_first-line') ||
      document.querySelector('.video-sections-head');
    if (sectionsHead && sectionsHead.parentElement) return { el: sectionsHead, before: false };
    const sections = document.querySelector('.video-sections');
    if (sections) return { el: sections, before: true };
    const right = document.querySelector('.right-container');
    if (right) return { el: right, before: true };
    return null;
  }

  function removeUi() {
    const root = document.getElementById(ROOT_ID);
    if (root) root.remove();
  }

  function ensureUi() {
    if (Date.now() < uiReadyAt) return;
    if (!state.pages || state.pages.length <= 1) {
      removeUi();
      return;
    }
    const existing = document.getElementById(ROOT_ID);
    if (existing && existing.isConnected) return;
    const root = buildUi();
    const point = insertPoint();
    if (!point) return;
    if (point.before) point.el.insertBefore(root, point.el.firstChild);
    else point.el.insertAdjacentElement('afterend', root);
  }

  function findVideo() {
    return (
      document.querySelector('.bpx-player-video-wrap video') ||
      document.querySelector('#bilibili-player video') ||
      document.querySelector('video')
    );
  }

  function compute() {
    if (!state.pages || state.pages.length === 0) return null;
    const video = state.video && state.video.isConnected ? state.video : findVideo();
    state.video = video || null;
    const count = state.pages.length;
    const part = Math.min(Math.max(state.currentP, 1), count);
    const idx = part - 1;
    const curDuration = state.pages[idx].duration || 0;
    const totalDuration = state.pages.reduce((sum, pg) => sum + (pg.duration || 0), 0);
    if (totalDuration <= 0) return null;
    const prevDuration = state.pages
      .slice(0, idx)
      .reduce((sum, pg) => sum + (pg.duration || 0), 0);
    const position = video && Number.isFinite(video.currentTime) ? Math.max(0, video.currentTime) : 0;
    const watched = prevDuration + (curDuration > 0 ? Math.min(position, curDuration) : position);
    const totalPct = Math.min(100, Math.max(0, (watched / totalDuration) * 100));
    const curPct =
      curDuration > 0 ? Math.min(100, Math.max(0, (position / curDuration) * 100)) : 0;
    return { totalPct, curPct, part, count };
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el && el.textContent !== text) el.textContent = text;
  }

  function setWidth(id, pct) {
    const el = document.getElementById(id);
    if (el) el.style.width = pct.toFixed(2) + '%';
  }

  function updateUi() {
    if (!document.getElementById(ROOT_ID)) return;
    const data = compute();
    if (!data) return;
    setText('bcp-total-pct', data.totalPct.toFixed(1) + '%');
    setText('bcp-cur-pct', data.curPct.toFixed(1) + '%');
    setText('bcp-part', '第 ' + data.part + '/' + data.count + ' P');
    setWidth('bcp-total-fill', data.totalPct);
    setWidth('bcp-cur-fill', data.curPct);
  }

  function tick() {
    const info = parseLocation();
    if (!info) {
      state.pages = null;
      removeUi();
      return;
    }
    const sameVideo =
      !!state.pages &&
      ((info.bvid && state.bvid === info.bvid) || (!info.bvid && info.aid && state.aid === info.aid));
    if (!sameVideo) {
      state.pages = null;
      state.bvid = info.bvid;
      state.aid = info.aid;
      state.currentP = info.p;
      loadPages(info);
    } else {
      state.currentP = info.p;
    }
    const video = state.video && state.video.isConnected ? state.video : findVideo();
    state.video = video || null;
    ensureUi();
    updateUi();
  }

  function init() {
    const info = parseLocation();
    if (!info) return;
    state.bvid = info.bvid;
    state.aid = info.aid;
    state.currentP = info.p;
    loadPages(info);
    ensureUi();
    updateUi();
    window.setInterval(tick, 500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();

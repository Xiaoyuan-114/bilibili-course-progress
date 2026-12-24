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
    endPage: null,
    markLoadedKey: null,
    picking: false,
    pendingEndPage: null,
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

  function markKeyFor(info) {
    return 'bcp:endPage:' + keyOf(info);
  }

  function endPageClamped() {
    if (!state.pages || !state.endPage) return null;
    return Math.min(Math.max(Math.floor(state.endPage), 1), state.pages.length);
  }

  function loadMark(info) {
    const key = markKeyFor(info);
    state.endPage = null;
    try {
      chrome.storage.local.get(key, (result) => {
        if (chrome.runtime.lastError) return;
        const infoNow = parseLocation();
        if (!infoNow || markKeyFor(infoNow) !== key) return;
        const value = result ? result[key] : undefined;
        state.endPage = Number.isFinite(value) && value >= 1 ? Math.floor(value) : null;
        updateUi();
      });
    } catch {
      state.endPage = null;
    }
  }

  function ensureMarkLoaded(info) {
    const key = markKeyFor(info);
    if (state.markLoadedKey === key) return;
    state.markLoadedKey = key;
    loadMark(info);
  }

  function setMark(page) {
    const info = parseLocation();
    if (!info) return;
    state.endPage = page;
    try {
      chrome.storage.local.set({ [markKeyFor(info)]: page });
    } catch {
    }
    updateUi();
  }

  function clearMark() {
    const info = parseLocation();
    if (!info) return;
    state.endPage = null;
    try {
      chrome.storage.local.remove(markKeyFor(info));
    } catch {
    }
    updateUi();
  }

  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      const info = parseLocation();
      if (!info) return;
      const key = markKeyFor(info);
      if (!Object.prototype.hasOwnProperty.call(changes, key)) return;
      const next = changes[key].newValue;
      state.endPage = Number.isFinite(next) && next >= 1 ? Math.floor(next) : null;
      updateUi();
    });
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
      '  <span class="bcp-label">本P</span>',
      '  <span class="bcp-pct bcp-pct-cur" id="bcp-cur-pct">--</span>',
      '</div>',
      '<div class="bcp-bar bcp-bar-thin"><div class="bcp-fill bcp-fill-cur" id="bcp-cur-fill"></div></div>',
      '<div class="bcp-line">',
      '  <span class="bcp-label">总进度</span>',
      '  <span class="bcp-part" id="bcp-part"></span>',
      '  <span class="bcp-pct" id="bcp-total-pct">--</span>',
      '</div>',
      '<div class="bcp-bar"><div class="bcp-fill bcp-fill-total" id="bcp-total-fill"></div></div>',
      '<div class="bcp-target">',
      '  <span class="bcp-label">目标</span>',
      '  <span class="bcp-target-text" id="bcp-target-text" aria-live="polite"></span>',
      '  <span class="bcp-remain" id="bcp-remain" hidden></span>',
      '  <span class="bcp-target-actions">',
      '    <button type="button" class="bcp-link" id="bcp-set-target">设置</button>',
      '    <button type="button" class="bcp-btn" id="bcp-save-target" hidden>保存</button>',
      '    <button type="button" class="bcp-link" id="bcp-cancel-pick" hidden>取消</button>',
      '    <button type="button" class="bcp-link bcp-link-quiet" id="bcp-clear-target" hidden>清除</button>',
      '  </span>',
      '</div>',
    ].join('');
    bindTargetUi(root);
    return root;
  }

  function bindTargetUi(root) {
    const setBtn = root.querySelector('#bcp-set-target');
    const saveBtn = root.querySelector('#bcp-save-target');
    const cancelBtn = root.querySelector('#bcp-cancel-pick');
    const clearBtn = root.querySelector('#bcp-clear-target');
    if (setBtn) setBtn.addEventListener('click', enterPickMode);
    if (saveBtn) saveBtn.addEventListener('click', savePending);
    if (cancelBtn) cancelBtn.addEventListener('click', exitPickMode);
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        clearMark();
      });
    }
  }

  const PICK_EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'];

  function getPRows() {
    const inner = Array.from(document.querySelectorAll('.page-list .simple-base-item.page-item'));
    if (inner.length > 0) {
      const active = inner.find((el) => el.classList.contains('active'));
      if (active) {
        const list = active.closest('.page-list');
        if (list) return Array.from(list.querySelectorAll('.simple-base-item.page-item'));
      }
      return inner;
    }
    const simple = Array.from(document.querySelectorAll('.simple-base-item.video-pod__item'));
    if (simple.length > 0) return simple;
    return Array.from(document.querySelectorAll('.video-pod__item')).filter(
      (el) => !el.classList.contains('pod-item') && !el.querySelector('.page-list')
    );
  }

  function pRowForTarget(target) {
    if (!(target instanceof Element)) return null;
    const rows = getPRows();
    if (rows.length === 0) return null;
    const inner = target.closest('.page-list .simple-base-item.page-item');
    if (inner && rows.includes(inner)) return inner;
    const item = target.closest('.video-pod__item, .simple-base-item');
    if (item && rows.includes(item)) return item;
    return null;
  }

  function pageForItem(item) {
    if (!state.pages || state.pages.length === 0) return null;
    const items = getPRows();
    const idx = items.indexOf(item);
    if (idx >= 0 && state.pages[idx]) return state.pages[idx].page;
    const key = item.getAttribute('data-key');
    if (key) {
      const byKey = state.pages.find((pg) => String(pg.cid) === key);
      if (byKey) return byKey.page;
    }
    return null;
  }

  function onPickKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      exitPickMode();
    }
  }

  function onPickEvent(event) {
    if (!state.picking) return;
    if (!(event.target instanceof Element)) return;
    const item = pRowForTarget(event.target);
    if (!item) return;
    event.stopPropagation();
    event.stopImmediatePropagation();
    if (event.type === 'click') {
      event.preventDefault();
      const page = pageForItem(item);
      if (page) {
        state.pendingEndPage = page;
        updateUi();
      }
    }
  }

  function enterPickMode() {
    if (!state.pages || state.pages.length <= 1 || state.picking) return;
    if (getPRows().length === 0) return;
    state.picking = true;
    state.pendingEndPage = null;
    document.documentElement.classList.add('bcp-picking');
    for (const type of PICK_EVENTS) document.addEventListener(type, onPickEvent, true);
    document.addEventListener('keydown', onPickKeydown, true);
    updateUi();
  }

  function detachPickListeners() {
    document.documentElement.classList.remove('bcp-picking');
    for (const type of PICK_EVENTS) document.removeEventListener(type, onPickEvent, true);
    document.removeEventListener('keydown', onPickKeydown, true);
  }

  function exitPickMode() {
    if (!state.picking) return;
    detachPickListeners();
    state.picking = false;
    state.pendingEndPage = null;
    updateUi();
  }

  function savePending() {
    if (!state.picking || state.pendingEndPage == null) return;
    if (!state.pages || state.pages.length === 0) return;
    const page = Math.min(Math.max(state.pendingEndPage, 1), state.pages.length);
    detachPickListeners();
    state.picking = false;
    state.pendingEndPage = null;
    setMark(page);
  }

  function refreshRowMarks() {
    const items = getPRows();
    if (items.length === 0 || !state.pages) return;
    const marked = endPageClamped();
    const pending = state.picking ? state.pendingEndPage : null;
    items.forEach((item, idx) => {
      const page = state.pages[idx] ? state.pages[idx].page : null;
      item.classList.toggle('bcp-pick-row', pending != null && page === pending);
      item.classList.toggle('bcp-target-row', pending == null && marked != null && page === marked);
    });
  }

  function insertPoint() {
    const innerRow =
      document.querySelector('.page-list .simple-base-item.page-item.active') ||
      document.querySelector('.page-list .simple-base-item.page-item');
    if (innerRow) {
      const list = innerRow.closest('.page-list');
      if (list && list.parentElement) return { el: list, before: true, sibling: true };
      const multi = innerRow.closest('.multi-p');
      if (multi && multi.parentElement) return { el: multi, before: true };
    }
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
    exitPickMode();
    const root = document.getElementById(ROOT_ID);
    if (root) root.remove();
  }

  function ensureUi() {
    if (Date.now() < uiReadyAt) return;
    if (!state.pages || state.pages.length <= 1) {
      removeUi();
      return;
    }
    const point = insertPoint();
    if (!point) return;
    let root = document.getElementById(ROOT_ID);
    if (!root) root = buildUi();
    if (point.before) {
      if (point.sibling) {
        const parent = point.el.parentElement;
        if (!parent) return;
        if (root.parentElement !== parent || root.nextElementSibling !== point.el) {
          parent.insertBefore(root, point.el);
        }
      } else if (root.parentElement !== point.el || point.el.firstElementChild !== root) {
        point.el.insertBefore(root, point.el.firstChild);
      }
    } else if (
      root.parentElement !== point.el.parentElement ||
      root.previousElementSibling !== point.el
    ) {
      point.el.insertAdjacentElement('afterend', root);
    }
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
    const marked = endPageClamped();
    const endPage = marked || count;
    const targetDuration = state.pages
      .slice(0, endPage)
      .reduce((sum, pg) => sum + (pg.duration || 0), 0);
    if (targetDuration <= 0) return null;
    const position = video && Number.isFinite(video.currentTime) ? Math.max(0, video.currentTime) : 0;
    let watched;
    if (part > endPage) {
      watched = targetDuration;
    } else {
      const prevDuration = state.pages
        .slice(0, idx)
        .reduce((sum, pg) => sum + (pg.duration || 0), 0);
      watched = prevDuration + (curDuration > 0 ? Math.min(position, curDuration) : position);
    }
    const totalPct = Math.min(100, Math.max(0, (watched / targetDuration) * 100));
    const curPct =
      curDuration > 0 ? Math.min(100, Math.max(0, (position / curDuration) * 100)) : 0;
    const pending = state.picking ? state.pendingEndPage : null;
    const remainEnd = pending != null ? Math.min(Math.max(pending, 1), count) : endPage;
    let remainingSeconds = 0;
    if (part <= remainEnd) {
      remainingSeconds =
        curDuration > 0 ? Math.max(0, curDuration - Math.min(position, curDuration)) : 0;
      for (let i = idx + 1; i < remainEnd; i++) {
        remainingSeconds += state.pages[i].duration || 0;
      }
    }
    return { totalPct, curPct, part, count, endPage: marked, remainingSeconds };
  }

  function formatRemain(seconds) {
    const total = Math.max(0, Math.ceil(seconds));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    return m + ':' + String(s).padStart(2, '0');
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
    const marked = endPageClamped();
    const pending = state.picking ? state.pendingEndPage : null;
    if (state.picking) {
      setText(
        'bcp-target-text',
        pending != null ? '第 ' + pending + '/' + data.count + ' P' : '点击右侧选集选择目标P'
      );
    } else {
      setText('bcp-target-text', marked ? '第 ' + marked + '/' + data.count + ' P' : '全部 ' + data.count + 'P');
    }
    const setBtn = document.getElementById('bcp-set-target');
    const saveBtn = document.getElementById('bcp-save-target');
    const cancelBtn = document.getElementById('bcp-cancel-pick');
    const clearBtn = document.getElementById('bcp-clear-target');
    if (setBtn) setBtn.hidden = state.picking;
    if (saveBtn) saveBtn.hidden = !state.picking || pending == null;
    if (cancelBtn) cancelBtn.hidden = !state.picking;
    if (clearBtn) clearBtn.hidden = state.picking || !marked;
    const remainEl = document.getElementById('bcp-remain');
    if (remainEl) {
      const hideRemain = state.picking && pending == null;
      remainEl.hidden = hideRemain;
      if (!hideRemain) {
        const focusEnd = pending != null ? pending : marked;
        remainEl.textContent =
          focusEnd != null && data.remainingSeconds <= 0
            ? '已达成'
            : '剩余 ' + formatRemain(data.remainingSeconds);
        remainEl.title = pending != null ? '到选定P结束' : focusEnd ? '到目标P结束' : '到课程结束';
      }
    }
    refreshRowMarks();
  }

  function tick() {
    const info = parseLocation();
    if (!info) {
      state.pages = null;
      state.endPage = null;
      state.markLoadedKey = null;
      removeUi();
      return;
    }
    const sameVideo =
      !!state.pages &&
      ((info.bvid && state.bvid === info.bvid) || (!info.bvid && info.aid && state.aid === info.aid));
    if (!sameVideo) {
      exitPickMode();
      state.pages = null;
      state.bvid = info.bvid;
      state.aid = info.aid;
      state.currentP = info.p;
      loadPages(info);
    } else {
      state.currentP = info.p;
    }
    ensureMarkLoaded(info);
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
    ensureMarkLoaded(info);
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

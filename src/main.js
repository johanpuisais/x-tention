(() => {
  'use strict';

  if (window.__xtViewCountInstalled) return;
  window.__xtViewCountInstalled = true;

  const MAX_CACHE_SIZE = 5000;
  const CACHE_TRIM_COUNT = 500;
  const VIEW_ICON_PATH =
    'M8.75 21V3h2v18h-2zM18 21V8.5h2V21h-2zM4 21l.004-10h2L6 21H4zm9.248 0v-7h2v7h-2z';

  /** @type {Map<string, number>} */
  const viewCache = new Map();

  const settings = {
    enabled: true,
    exactFormat: false,
  };

  let scanScheduled = false;
  let lastUrl = location.href;
  let cachedCurrentUser = null;
  let cachedTypography = null;

  // ---------------------------------------------------------------------------
  // Cache & Formatting
  // ---------------------------------------------------------------------------

  function setViewCount(tweetId, rawCount) {
    if (!tweetId || typeof tweetId !== 'string') return false;
    if (!/^\d+$/.test(tweetId)) return false;
    if (rawCount === undefined || rawCount === null || rawCount === '') return false;

    const count = Number(rawCount);
    if (!Number.isFinite(count) || count < 0) return false;

    const prev = viewCache.get(tweetId);
    if (prev === count) return false;

    if (viewCache.size >= MAX_CACHE_SIZE && !viewCache.has(tweetId)) {
      let removed = 0;
      for (const key of viewCache.keys()) {
        viewCache.delete(key);
        removed += 1;
        if (removed >= CACHE_TRIM_COUNT) break;
      }
    }

    viewCache.set(tweetId, count);
    return true;
  }

  function getLocale() {
    return (document.documentElement && document.documentElement.lang) || navigator.language || 'fr';
  }

  function formatCompact(count) {
    const locale = getLocale();
    if (count < 1000) {
      return String(count);
    }
    try {
      return new Intl.NumberFormat(locale, {
        notation: 'compact',
        maximumFractionDigits: count >= 100000 ? 0 : 1,
      }).format(count);
    } catch (_) {
      if (count >= 1e9) return (count / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
      if (count >= 1e6) return (count / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
      return (count / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    }
  }

  function formatExact(count) {
    const locale = getLocale();
    try {
      return new Intl.NumberFormat(locale).format(count);
    } catch (_) {
      return String(count);
    }
  }

  function formatLabel(count) {
    const locale = getLocale().toLowerCase();
    const exact = formatExact(count);
    if (locale.startsWith('fr')) {
      return `${exact} ${count > 1 ? 'vues' : 'vue'}`;
    }
    return `${exact} ${count === 1 ? 'view' : 'views'}`;
  }

  // ---------------------------------------------------------------------------
  // Recursive Payload Extraction (GraphQL + REST)
  // ---------------------------------------------------------------------------

  function extractViewsFromData(root) {
    if (!root || typeof root !== 'object') return false;

    let updated = false;
    const stack = [root];
    const seen = new WeakSet();

    while (stack.length > 0) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      if (seen.has(node)) continue;
      seen.add(node);

      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i += 1) {
          const item = node[i];
          if (item && typeof item === 'object') {
            stack.push(item);
          }
        }
        continue;
      }

      // Standard GraphQL Tweet / TweetWithVisibilityResults inner tweet
      const viewsObj =
        (node.views && typeof node.views === 'object' ? node.views : null) ||
        (node.ext_views && typeof node.ext_views === 'object' ? node.ext_views : null);

      if (viewsObj && viewsObj.count !== undefined && viewsObj.count !== null) {
        const tweetId =
          (typeof node.rest_id === 'string' && node.rest_id) ||
          (typeof node.id_str === 'string' && node.id_str) ||
          (node.legacy && typeof node.legacy.id_str === 'string' && node.legacy.id_str) ||
          null;

        if (tweetId && setViewCount(tweetId, viewsObj.count)) {
          updated = true;
        }
      }

      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i += 1) {
        const key = keys[i];
        // Skip clearly irrelevant large subtrees when safe
        if (key === 'user_results' || key === 'clientEventInfo' || key === 'mediaStats') {
          continue;
        }
        const val = node[key];
        if (val && typeof val === 'object') {
          stack.push(val);
        }
      }
    }

    return updated;
  }

  function processPayload(data) {
    try {
      const updated = extractViewsFromData(data);
      if (updated) {
        scheduleScan();
      }
    } catch (_) {
      // Never interfere with host app
    }
  }

  // ---------------------------------------------------------------------------
  // Network Interception: fetch & XMLHttpRequest
  // ---------------------------------------------------------------------------

  function isTargetApiUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return (
      url.includes('/i/api/graphql/') ||
      url.includes('/i/api/2/') ||
      url.includes('/i/api/1.1/') ||
      url.includes('/graphql/')
    );
  }

  // Hook XMLHttpRequest (primary transport used by X web client)
  const origXhrOpen = XMLHttpRequest.prototype.open;
  const origXhrSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url) {
    try {
      this.__xtUrl = typeof url === 'string' ? url : String(url || '');
    } catch (_) {
      this.__xtUrl = '';
    }
    return origXhrOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function () {
    if (isTargetApiUrl(this.__xtUrl)) {
      this.addEventListener('load', function () {
        try {
          if (this.status < 200 || this.status >= 300) return;
          let data = null;
          if (this.responseType === 'json') {
            data = this.response;
          } else if (this.responseType === '' || this.responseType === 'text') {
            const text = this.responseText;
            if (!text || (text[0] !== '{' && text[0] !== '[')) return;
            data = JSON.parse(text);
          }
          if (data) processPayload(data);
        } catch (_) {
          // Ignore non-JSON or aborted responses
        }
      });
    }
    return origXhrSend.apply(this, arguments);
  };

  // Hook window.fetch
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (input) {
      let url = '';
      try {
        if (typeof input === 'string') {
          url = input;
        } else if (input && typeof input.url === 'string') {
          url = input.url;
        }
      } catch (_) {}

      const result = origFetch.apply(this, arguments);

      if (isTargetApiUrl(url) && result && typeof result.then === 'function') {
        result
          .then((response) => {
            if (!response || !response.ok) return null;
            return response.clone().json();
          })
          .then((data) => {
            if (data) processPayload(data);
          })
          .catch(() => {});
      }

      return result;
    };
  }

  // ---------------------------------------------------------------------------
  // React Fiber Fallback (for hydrated/cached tweets not coming from a fresh XHR)
  // ---------------------------------------------------------------------------

  function findViewsInCandidate(obj, tweetId) {
    if (!obj || typeof obj !== 'object') return null;

    const id =
      (typeof obj.rest_id === 'string' && obj.rest_id) ||
      (typeof obj.id_str === 'string' && obj.id_str) ||
      (obj.legacy && typeof obj.legacy.id_str === 'string' && obj.legacy.id_str) ||
      null;

    if (id === tweetId) {
      const viewsObj = obj.views || obj.ext_views;
      if (viewsObj && viewsObj.count !== undefined && viewsObj.count !== null && viewsObj.count !== '') {
        return viewsObj.count;
      }
      if (obj.view_count !== undefined && obj.view_count !== null && obj.view_count !== '') {
        return obj.view_count;
      }
    }

    // Check nested retweeted/wrapped tweet object
    if (obj.tweet && typeof obj.tweet === 'object') {
      const nested = findViewsInCandidate(obj.tweet, tweetId);
      if (nested !== null) return nested;
    }
    if (obj.retweeted_status_result && obj.retweeted_status_result.result) {
      const nested = findViewsInCandidate(obj.retweeted_status_result.result, tweetId);
      if (nested !== null) return nested;
    }

    return null;
  }

  function extractViewCountFromReact(article, tweetId) {
    try {
      const keys = Object.keys(article);
      let fiberKey = null;
      for (let i = 0; i < keys.length; i += 1) {
        if (keys[i].startsWith('__reactFiber$') || keys[i].startsWith('__reactInternalInstance$')) {
          fiberKey = keys[i];
          break;
        }
      }
      if (!fiberKey) return null;

      let fiber = article[fiberKey];
      let depth = 0;

      while (fiber && depth < 30) {
        const props = fiber.memoizedProps;
        if (props && typeof props === 'object') {
          const candidates = [
            props,
            props.tweet,
            props.status,
            props.item,
            props.entry,
            props.focalTweet,
            props.data,
            props.tweetResult && props.tweetResult.result,
          ];
          for (let i = 0; i < candidates.length; i += 1) {
            const count = findViewsInCandidate(candidates[i], tweetId);
            if (count !== null) {
              setViewCount(tweetId, count);
              return viewCache.get(tweetId);
            }
          }
        }
        fiber = fiber.return;
        depth += 1;
      }
    } catch (_) {}
    return null;
  }

  // ---------------------------------------------------------------------------
  // DOM Parsing & Injection
  // ---------------------------------------------------------------------------

  function extractTweetInfo(article) {
    const statusLinks = article.querySelectorAll('a[href*="/status/"]');
    let fallbackInfo = null;

    for (let i = 0; i < statusLinks.length; i += 1) {
      const link = statusLinks[i];
      const href = link.getAttribute('href') || '';
      const match = href.match(/^\/([^/]+)\/status\/(\d+)(?:\/|$|\?)/);
      if (!match) continue;

      const info = {
        user: match[1],
        tweetId: match[2],
        statusPath: `/${match[1]}/status/${match[2]}`,
        hasTime: Boolean(link.querySelector('time')),
      };

      // The primary tweet permalink always wraps the <time> element
      if (info.hasTime) {
        return info;
      }

      if (!fallbackInfo) {
        fallbackInfo = info;
      }
    }

    return fallbackInfo;
  }

  function isFocalTweet(article, tweetId) {
    const pathMatch = location.pathname.match(/\/status\/(\d+)/);
    if (!pathMatch || pathMatch[1] !== tweetId) return false;

    // On a focal tweet detail view, the timestamp sits outside [data-testid="User-Name"]
    // and X already shows the native views count right beside the full timestamp.
    const timeInUserName = article.querySelector('[data-testid="User-Name"] a[href*="/status/"] time');
    return !timeInUserName;
  }

  function findDirectChild(parent, descendant) {
    let el = descendant;
    while (el && el.parentElement !== parent) {
      el = el.parentElement;
    }
    return el && el.parentElement === parent ? el : null;
  }

  function getCurrentUsername() {
    const profileLink = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
    if (profileLink) {
      const href = profileLink.getAttribute('href') || '';
      const match = href.match(/^\/([^/?#]+)/);
      if (match && match[1]) {
        cachedCurrentUser = match[1].toLowerCase();
        return cachedCurrentUser;
      }
    }

    const switcher = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]');
    if (switcher) {
      const text = switcher.textContent || '';
      const handleMatch = text.match(/@([A-Za-z0-9_]{1,15})/);
      if (handleMatch && handleMatch[1]) {
        cachedCurrentUser = handleMatch[1].toLowerCase();
        return cachedCurrentUser;
      }
    }

    return cachedCurrentUser;
  }

  function isOwnPost(userHandle) {
    if (!userHandle) return false;
    const current = getCurrentUsername();
    return Boolean(current && current === userHandle.toLowerCase());
  }

  function createViewSlot(info, count) {
    const slot = document.createElement('div');
    slot.className = 'xt-views-slot';

    const link = document.createElement('a');
    link.className = 'xt-views-link';
    link.setAttribute('role', 'link');
    link.addEventListener('click', (e) => {
      e.stopPropagation();

      // Allow Ctrl/Cmd/Shift/middle-click to open the href natively in a new tab
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
        return;
      }

      const tweetUser = slot.dataset.user || '';
      const statusPath = slot.dataset.statusPath || '';

      // Own post: open native /analytics page
      if (isOwnPost(tweetUser)) {
        return;
      }

      // Other users' posts: smooth SPA navigation to the post detail via X's native link
      e.preventDefault();
      const article = slot.closest('article[data-testid="tweet"]');
      if (article && statusPath) {
        const nativeLink =
          article.querySelector(`a[href="${statusPath}"]`) ||
          Array.from(article.querySelectorAll('a[href*="/status/"]')).find((a) =>
            Boolean(a.querySelector('time'))
          );
        if (nativeLink) {
          nativeLink.click();
          return;
        }
      }
      if (statusPath) {
        window.location.assign(statusPath);
      }
    });

    const iconWrap = document.createElement('div');
    iconWrap.className = 'xt-views-icon-wrap';

    const iconBg = document.createElement('div');
    iconBg.className = 'xt-views-icon-bg';

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'xt-views-icon');

    const g = document.createElementNS(svgNS, 'g');
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', VIEW_ICON_PATH);

    g.appendChild(path);
    svg.appendChild(g);
    iconWrap.appendChild(iconBg);
    iconWrap.appendChild(svg);

    const countSpan = document.createElement('span');
    countSpan.className = 'xt-views-count';

    link.appendChild(iconWrap);
    link.appendChild(countSpan);
    slot.appendChild(link);

    updateViewSlot(slot, info, count);
    return slot;
  }

  function updateViewSlot(slot, info, count) {
    const exactFlag = settings.exactFormat ? '1' : '0';
    const ownFlag = isOwnPost(info.user) ? '1' : '0';
    if (
      slot.dataset.tweetId === info.tweetId &&
      slot.dataset.count === String(count) &&
      slot.dataset.exact === exactFlag &&
      slot.dataset.own === ownFlag
    ) {
      return;
    }

    const displayText = settings.exactFormat ? formatExact(count) : formatCompact(count);
    const fullLabel = formatLabel(count);

    slot.dataset.tweetId = info.tweetId;
    slot.dataset.user = info.user;
    slot.dataset.statusPath = info.statusPath;
    slot.dataset.count = String(count);
    slot.dataset.exact = exactFlag;
    slot.dataset.own = ownFlag;

    const link = slot.querySelector('.xt-views-link');
    const countSpan = slot.querySelector('.xt-views-count');

    if (link) {
      link.href = ownFlag === '1' ? `${info.statusPath}/analytics` : info.statusPath;
      link.title = fullLabel;
      link.setAttribute('aria-label', fullLabel);
    }
    if (countSpan) {
      countSpan.textContent = displayText;
    }
  }

  function findReferenceTextNode(actionBar) {
    const selectors = [
      '[data-testid="reply"] [data-testid="app-text-transition-container"] span',
      '[data-testid="retweet"] [data-testid="app-text-transition-container"] span',
      '[data-testid="like"] [data-testid="app-text-transition-container"] span',
      '[data-testid="unlike"] [data-testid="app-text-transition-container"] span',
      '[data-testid="reply"] div[dir="ltr"]',
    ];
    for (let i = 0; i < selectors.length; i += 1) {
      const el = actionBar.querySelector(selectors[i]);
      if (el) return el;
    }
    return null;
  }

  function syncSlotStyle(slot, actionBar, refBtn) {
    if (!refBtn) return;
    try {
      const colorTarget = refBtn.querySelector('svg') || refBtn;
      const color = getComputedStyle(colorTarget).color;
      if (color) {
        slot.style.setProperty('--xt-muted-color', color);
      }

      if (!cachedTypography) {
        const textNode = findReferenceTextNode(actionBar);
        if (textNode) {
          const cs = getComputedStyle(textNode);
          if (cs.fontFamily && cs.fontFamily.toLowerCase().includes('chirp')) {
            cachedTypography = {
              fontFamily: cs.fontFamily,
              fontSize: cs.fontSize || '13px',
              fontWeight: cs.fontWeight || '400',
              lineHeight: cs.lineHeight || '16px',
              letterSpacing: cs.letterSpacing || 'normal',
            };
          }
        }
      }

      if (cachedTypography) {
        slot.style.setProperty('--xt-font-family', cachedTypography.fontFamily);
        slot.style.setProperty('--xt-font-size', cachedTypography.fontSize);
        slot.style.setProperty('--xt-font-weight', cachedTypography.fontWeight);
        slot.style.setProperty('--xt-line-height', cachedTypography.lineHeight);
        slot.style.setProperty('--xt-letter-spacing', cachedTypography.letterSpacing);
      }
    } catch (_) {}
  }

  function processArticle(article) {
    const info = extractTweetInfo(article);
    if (!info) return;

    const likeBtn = article.querySelector('[data-testid="like"], [data-testid="unlike"]');
    const replyBtn = article.querySelector('[data-testid="reply"]');
    const anchorBtn = likeBtn || replyBtn;
    if (!anchorBtn) return;

    const actionBar = anchorBtn.closest('div[role="group"]');
    if (!actionBar) return;

    const existingSlot = actionBar.querySelector('.xt-views-slot');

    // Never duplicate if X already renders a native views/analytics button or focal tweet stats
    const hasNativeAnalytics = Boolean(
      actionBar.querySelector('a[href$="/analytics"]:not(.xt-views-link)')
    );
    if (hasNativeAnalytics || isFocalTweet(article, info.tweetId)) {
      if (existingSlot) existingSlot.remove();
      return;
    }

    let count = viewCache.get(info.tweetId);
    if (count === undefined) {
      const reactCount = extractViewCountFromReact(article, info.tweetId);
      if (reactCount !== null && reactCount !== undefined) {
        count = reactCount;
      }
    }

    if (count === undefined) {
      // Remove stale slot if virtualized DOM reused this article for a different tweet
      if (existingSlot && existingSlot.dataset.tweetId !== info.tweetId) {
        existingSlot.remove();
      }
      return;
    }

    if (existingSlot) {
      updateViewSlot(existingSlot, info, count);
      syncSlotStyle(existingSlot, actionBar, replyBtn || likeBtn);
      return;
    }

    // Insert right after the Like slot, keeping Grok and Bookmark/Share intact
    const likeSlot = findDirectChild(actionBar, likeBtn || anchorBtn);
    if (!likeSlot) return;

    const slot = createViewSlot(info, count);
    syncSlotStyle(slot, actionBar, replyBtn || likeBtn);
    likeSlot.insertAdjacentElement('afterend', slot);
  }

  function scanVisibleTweets() {
    scanScheduled = false;

    if (location.href !== lastUrl) {
      lastUrl = location.href;
    }

    if (!settings.enabled) return;

    const articles = document.querySelectorAll('article[data-testid="tweet"]');
    for (let i = 0; i < articles.length; i += 1) {
      processArticle(articles[i]);
    }
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    requestAnimationFrame(scanVisibleTweets);
  }

  // ---------------------------------------------------------------------------
  // Bridge Messaging (Settings & Stats)
  // ---------------------------------------------------------------------------

  function applySettings(newSettings) {
    if (!newSettings || typeof newSettings !== 'object') return;
    if (typeof newSettings.enabled === 'boolean') {
      settings.enabled = newSettings.enabled;
    }
    if (typeof newSettings.exactFormat === 'boolean') {
      settings.exactFormat = newSettings.exactFormat;
    }
    if (document.documentElement) {
      document.documentElement.classList.toggle('xt-disabled', !settings.enabled);
    }
    if (settings.enabled) {
      scheduleScan();
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== 'xt-bridge') {
      return;
    }
    const { type, payload, requestId } = event.data;

    if (type === 'SETTINGS') {
      applySettings(payload);
    } else if (type === 'GET_STATS') {
      window.postMessage(
        {
          source: 'xt-main',
          type: 'STATS',
          requestId,
          payload: {
            cachedCount: viewCache.size,
            visibleCount: document.querySelectorAll('.xt-views-slot').length,
          },
        },
        '*'
      );
    }
  });

  // ---------------------------------------------------------------------------
  // Startup & Observer
  // ---------------------------------------------------------------------------

  function startObserver() {
    // Hydrate from SSR initial state if present
    if (window.__INITIAL_STATE__) {
      processPayload(window.__INITIAL_STATE__);
    }

    const target = document.body || document.documentElement;
    if (!target) return;

    const observer = new MutationObserver((mutations) => {
      if (!settings.enabled) return;
      for (let i = 0; i < mutations.length; i += 1) {
        if (mutations[i].addedNodes.length > 0) {
          scheduleScan();
          break;
        }
      }
    });

    observer.observe(target, { childList: true, subtree: true });

    // Notify bridge that MAIN script is ready to receive saved settings
    window.postMessage({ source: 'xt-main', type: 'READY' }, '*');
    scheduleScan();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    startObserver();
  }
})();

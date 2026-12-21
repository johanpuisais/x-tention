(() => {
  'use strict';

  const DEFAULT_SETTINGS = {
    enabled: true,
    exactFormat: false,
  };

  let currentSettings = { ...DEFAULT_SETTINGS };
  const pendingStatRequests = new Map();
  let reqSeq = 0;

  function pushSettingsToMain(settings) {
    window.postMessage(
      {
        source: 'xt-bridge',
        type: 'SETTINGS',
        payload: settings,
      },
      '*'
    );
  }

  function loadAndPushSettings() {
    chrome.storage.local.get(DEFAULT_SETTINGS, (stored) => {
      if (chrome.runtime.lastError) return;
      currentSettings = {
        enabled: Boolean(stored.enabled),
        exactFormat: Boolean(stored.exactFormat),
      };
      pushSettingsToMain(currentSettings);
    });
  }

  // Listen to MAIN world messages
  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== 'xt-main') {
      return;
    }

    const { type, requestId, payload } = event.data;
    if (type === 'READY') {
      pushSettingsToMain(currentSettings);
    } else if (type === 'STATS' && pendingStatRequests.has(requestId)) {
      const resolve = pendingStatRequests.get(requestId);
      pendingStatRequests.delete(requestId);
      resolve(payload);
    }
  });

  // React to live changes from the popup
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    let changed = false;
    if (changes.enabled) {
      currentSettings.enabled = Boolean(changes.enabled.newValue);
      changed = true;
    }
    if (changes.exactFormat) {
      currentSettings.exactFormat = Boolean(changes.exactFormat.newValue);
      changed = true;
    }
    if (changed) {
      pushSettingsToMain(currentSettings);
    }
  });

  // Respond to popup queries for live stats on the active tab
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== 'GET_STATS') return false;

    reqSeq += 1;
    const requestId = reqSeq;

    const timer = setTimeout(() => {
      if (pendingStatRequests.has(requestId)) {
        pendingStatRequests.delete(requestId);
        sendResponse({ cachedCount: 0, visibleCount: 0 });
      }
    }, 600);

    pendingStatRequests.set(requestId, (stats) => {
      clearTimeout(timer);
      sendResponse(stats);
    });

    window.postMessage(
      {
        source: 'xt-bridge',
        type: 'GET_STATS',
        requestId,
      },
      '*'
    );

    return true;
  });

  loadAndPushSettings();
})();

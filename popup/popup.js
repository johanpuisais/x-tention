(() => {
  'use strict';

  const DEFAULT_SETTINGS = {
    enabled: true,
    exactFormat: false,
  };

  const toggleEnabled = document.getElementById('toggle-enabled');
  const toggleExact = document.getElementById('toggle-exact');
  const statusBadge = document.getElementById('status-badge');
  const statVisible = document.getElementById('stat-visible');
  const statCached = document.getElementById('stat-cached');
  const footerNote = document.getElementById('footer-note');

  function updateBadge(enabled) {
    statusBadge.textContent = enabled ? 'Actif' : 'Pause';
    statusBadge.className = `badge ${enabled ? 'badge-on' : 'badge-off'}`;
  }

  function loadSettings() {
    chrome.storage.local.get(DEFAULT_SETTINGS, (stored) => {
      if (chrome.runtime.lastError) return;
      const enabled = Boolean(stored.enabled);
      const exactFormat = Boolean(stored.exactFormat);
      toggleEnabled.checked = enabled;
      toggleExact.checked = exactFormat;
      updateBadge(enabled);
    });
  }

  function loadActiveTabStats() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || !tab.id) return;

      chrome.tabs.sendMessage(tab.id, { type: 'GET_STATS' }, (response) => {
        if (chrome.runtime.lastError || !response) {
          return;
        }
        statVisible.textContent = String(response.visibleCount ?? 0);
        statCached.textContent = String(response.cachedCount ?? 0);
        footerNote.textContent = 'Interception API active sur cet onglet.';
      });
    });
  }

  toggleEnabled.addEventListener('change', () => {
    const enabled = toggleEnabled.checked;
    updateBadge(enabled);
    chrome.storage.local.set({ enabled });
  });

  toggleExact.addEventListener('change', () => {
    chrome.storage.local.set({ exactFormat: toggleExact.checked });
  });

  loadSettings();
  loadActiveTabStats();
})();

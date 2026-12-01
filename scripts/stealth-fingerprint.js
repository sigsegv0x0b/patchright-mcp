'use strict';

// Conservative fingerprint-gap filler. Runs before every document.
// Only fills values that are missing/broken; never contradicts real ones
// (real GPU, real fonts, real hardware) - mismatched spoofing is a signal.

(() => {
  try {
    if (navigator.webdriver)
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined, configurable: true });
  } catch {}

  try {
    if (!window.chrome) {
      window.chrome = { runtime: {} };
    } else if (!window.chrome.runtime) {
      window.chrome.runtime = {};
    }
  } catch {}

  try {
    if (!navigator.languages || navigator.languages.length === 0) {
      Object.defineProperty(navigator, 'languages', {
        get: () => ['en-US', 'en'],
        configurable: true,
      });
    }
  } catch {}

  try {
    if (!navigator.plugins || navigator.plugins.length === 0) {
      Object.defineProperty(navigator, 'plugins', {
        get: () => [1, 2, 3, 4, 5],
        configurable: true,
      });
    }
  } catch {}

  // Headless/automation contexts sometimes report 'denied' for notifications,
  // which no normal browser does on first visit.
  try {
    const perms = navigator.permissions;
    if (perms && perms.query) {
      const originalQuery = perms.query.bind(perms);
      perms.query = (params) =>
        params && params.name === 'notifications'
          ? Promise.resolve({ state: Notification.permission, onchange: null })
          : originalQuery(params);
    }
  } catch {}
})();

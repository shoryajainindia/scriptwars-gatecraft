'use strict';

window.GateCraft = window.GateCraft || {};

(function (GC) {
  const THEME_STORAGE_KEY = 'scriptwars.theme';
  const VALID_THEMES = ['purple', 'burgundy', 'light'];
  const DEFAULT_THEME = 'purple';

  function normalizeTheme(value) {
    return VALID_THEMES.includes(value) ? value : DEFAULT_THEME;
  }

  function getSavedTheme() {
    try {
      return normalizeTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
    } catch (_err) {
      return DEFAULT_THEME;
    }
  }

  function saveTheme(theme) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (_err) {
      // Ignore storage quota or private-mode restrictions.
    }
  }

  function syncButtons(activeTheme) {
    const buttons = document.querySelectorAll('[data-theme-value]');
    for (const btn of buttons) {
      const isActive = btn.getAttribute('data-theme-value') === activeTheme;
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      btn.classList.toggle('is-active', isActive);
    }
  }

  function applyTheme(nextTheme, persist) {
    const theme = normalizeTheme(nextTheme);
    document.documentElement.dataset.theme = theme;
    syncButtons(theme);
    if (persist) {
      saveTheme(theme);
    }
    window.dispatchEvent(new CustomEvent('themechange', { detail: { theme } }));
    return theme;
  }

  function initTheme() {
    const initial = getSavedTheme();
    applyTheme(initial, false);

    const switcher = document.getElementById('theme-switcher');
    if (!switcher) return;

    switcher.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-theme-value]');
      if (!btn) return;
      const chosen = btn.getAttribute('data-theme-value');
      if (chosen) {
        applyTheme(chosen, true);
      }
    });
  }

  GC.theme = {
    get: () => normalizeTheme(document.documentElement.dataset.theme),
    set: (theme) => applyTheme(theme, true),
    VALID_THEMES: VALID_THEMES.slice()
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTheme);
  } else {
    initTheme();
  }
})(window.GateCraft);

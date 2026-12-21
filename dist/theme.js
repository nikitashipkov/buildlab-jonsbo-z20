(() => {
  const root = document.documentElement;
  const key = 'buildlab-theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  let choice;
  try { choice = localStorage.getItem(key); } catch { /* Storage is optional. */ }

  function apply() {
    const dark = choice === 'dark' || (choice !== 'light' && system.matches);
    root.dataset.theme = dark ? 'dark' : 'light';
    const button = document.getElementById('themeToggle');
    if (button) button.setAttribute('aria-pressed', String(dark));
  }

  apply();
  system.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    const button = document.getElementById('themeToggle');
    apply();
    button.addEventListener('click', () => {
      choice = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(key, choice); } catch { /* Keep the choice for this page. */ }
      apply();
    });
  });
})();

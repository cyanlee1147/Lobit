(() => {
  const button = document.getElementById('lobitInstallPrompt');
  let installPrompt;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    button.hidden = false;
  });
  button.addEventListener('click', async () => {
    if (!installPrompt) return;
    const pending = installPrompt;
    installPrompt = undefined;
    button.hidden = true;
    try { await pending.prompt(); } catch { /* 手動安裝步驟仍可使用 */ }
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = undefined;
    button.hidden = true;
    document.getElementById('lobitMobileInstall').open = false;
  });
})();

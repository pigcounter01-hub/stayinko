let pendingInstall;
let updateInstallPage = ()=>{};

window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  pendingInstall = event;
  updateInstallPage();
});
window.addEventListener('appinstalled',()=>{
  pendingInstall = null;
  updateInstallPage(true);
});

export function mountPwaInstall(container) {
  const button = container.querySelector('button');
  const status = container.querySelector('output');
  const instructions = container.querySelector('details');
  updateInstallPage = (installed=false)=>{
    const runningAsApp = installed || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    button.hidden = runningAsApp || !pendingInstall;
    instructions.hidden = runningAsApp || Boolean(pendingInstall);
    if (runningAsApp) status.textContent = container.dataset.installedText || 'StayInKo is installed.';
  };
  button.addEventListener('click',async ()=>{
    const prompt = pendingInstall;
    if (!prompt) return;
    pendingInstall = null;
    button.disabled = true;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome==='accepted') {
        updateInstallPage(true);
        return;
      }
      status.textContent = container.dataset.cancelledText || 'Installation was cancelled.';
    } catch {
      status.textContent = container.dataset.failedText || 'Could not open the install prompt. Use your browser menu to install.';
    } finally {
      button.disabled = false;
    }
    updateInstallPage();
  });
  updateInstallPage();
}

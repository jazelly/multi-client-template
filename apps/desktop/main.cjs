// The desktop app is a window onto the web app: same UI on macOS and Windows, data and sign-in on the server.
const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('node:path');

// The Vite dev server in development; set APP_URL to the server that serves the built web app otherwise.
const url = app.isPackaged ? require('./package.json').webOrigin : process.env.APP_URL || 'http://localhost:5173';

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  win.webContents.on('did-fail-load', (_e, _code, desc, failedUrl) => {
    if (failedUrl !== url && failedUrl !== `${url}/`) return;
    const msg = `<body style="font:14px system-ui;padding:48px"><h2>Cannot reach ${url}</h2><p>${desc}. Start it (pnpm dev), then reopen the app.</p></body>`;
    win.loadURL(`data:text/html,${encodeURIComponent(msg)}`);
  });
  win.loadURL(url);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
}

function checkForUpdates() {
  if (!app.isPackaged || !['darwin', 'win32'].includes(process.platform)) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.on('error', error => console.error('Update failed:', error.message));
  autoUpdater.on('update-downloaded', async () => {
    const { response } = await dialog.showMessageBox({
      message: 'An update is ready. Restart to install it?',
      buttons: ['Restart', 'Later'], cancelId: 1,
    });
    if (response === 0) autoUpdater.quitAndInstall();
  });
  void autoUpdater.checkForUpdates().catch(error => console.error('Update check failed:', error.message));
}

app.whenReady().then(() => {
  checkForUpdates();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

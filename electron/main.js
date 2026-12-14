const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('node:path');
const { startStaticServer } = require('./staticServer');

const desktopPort = 19473;
const desktopUrl = `http://127.0.0.1:${desktopPort}`;
const distDir = path.join(__dirname, '..', 'dist');
let server;
let mainWindow;

function openExternal(url) {
  if (['https:', 'mailto:', 'whatsapp:'].includes(new URL(url).protocol)) {
    void shell.openExternal(url).catch(error => console.error('Gagal membuka tautan:', error));
  }
}

async function openMainWindow() {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    return;
  }

  if (!server) server = await startStaticServer(distDir, desktopPort);
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'BarberEase POS',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  mainWindow = window;
  window.on('closed', () => { mainWindow = undefined; });

  window.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin === desktopUrl) return;
    event.preventDefault();
    openExternal(url);
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    const target = new URL(url);
    // Receipt printing opens a blank window and writes the receipt with document.write.
    if (target.origin === desktopUrl || target.href === 'about:blank') return { action: 'allow' };
    openExternal(url);
    return { action: 'deny' };
  });

  await window.loadURL(desktopUrl);
}

function showStartupError(error) {
  console.error('BarberEase POS gagal dibuka:', error);
  const message = error.code === 'EADDRINUSE'
    ? `Port lokal ${desktopPort} sedang dipakai. Tutup aplikasi yang memakai port tersebut, lalu buka kembali BarberEase POS.`
    : 'Tampilan BarberEase POS gagal dimuat. Coba buka ulang atau pasang kembali aplikasinya.';
  dialog.showErrorBox('BarberEase POS', message);
  app.quit();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(openMainWindow).catch(showStartupError);
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.on('activate', () => {
    if (!mainWindow) void openMainWindow().catch(showStartupError);
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('will-quit', () => { server?.close(); });
}

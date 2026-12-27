const { app, BrowserWindow, Menu, dialog, powerSaveBlocker } = require('electron');
const { createServer } = require('./server.js');

let game;
let url;

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 650,
    title: 'Своя Игра', backgroundColor: '#050b2e',
    webPreferences: { contextIsolation: true, sandbox: true, autoplayPolicy: 'no-user-gesture-required' },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadURL(`${url}/tv.html`);
}

app.whenReady().then(async () => {
  try {
    // вопросы и сохранение лежат в ~/Library/Application Support — их можно менять и в .app
    game = createServer({ dataDir: app.getPath('userData') });
    url = await game.start();
  } catch (e) {
    dialog.showErrorBox('Своя Игра не запустилась', e.code === 'EADDRINUSE'
      ? 'Порт 3000 занят. Возможно, игра уже открыта.' : e.message);
    return app.quit();
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]));
  powerSaveBlocker.start('prevent-display-sleep');
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});

app.on('before-quit', () => game?.stop());
app.on('window-all-closed', () => app.quit());

'use strict';
const { app, BrowserWindow, screen, dialog, Menu, powerSaveBlocker } = require('electron');
const path = require('node:path');
const { createServer } = require('../server.cjs');
let server;
let operatorWindow;
let stageWindow;

function makeWindow(url, bounds, fullscreen = false, minWidth = (fullscreen ? 800 : 920)) {
  const win = new BrowserWindow({
    x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
    minWidth, minHeight: fullscreen ? 500 : 480,
    title: 'Своя игра — Студия', backgroundColor: '#07101f', show: false,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.loadURL(url);
  win.once('ready-to-show', () => { win.show(); if (fullscreen) win.setFullScreen(true); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.endsWith('/stage.html') && stageWindow && !stageWindow.isDestroyed()) {
      stageWindow.show();
      stageWindow.focus();
    }
    return { action: 'deny' };
  });
  return win;
}

app.whenReady().then(async () => {
  try {
    server = createServer({ dataDir: app.getPath('userData'), port: 3210 });
    const info = await server.start();
    const displays = screen.getAllDisplays();
    const primary = screen.getPrimaryDisplay();
    const external = displays.find(d => d.id !== primary.id);
    const operatorBounds = external ? primary.workArea : {
      x: primary.workArea.x, y: primary.workArea.y,
      width: Math.round(primary.workArea.width * 0.62), height: primary.workArea.height,
    };
    operatorWindow = makeWindow(`${info.url}/operator.html`, operatorBounds, false, external ? 920 : 760);
    stageWindow = makeWindow(`${info.url}/stage.html`, external ? external.bounds : {
      x: primary.workArea.x + operatorBounds.width, y: primary.workArea.y,
      width: Math.round(primary.workArea.width * 0.38), height: primary.workArea.height,
    }, !!external, external ? 800 : 380);
    if (!external) {
      dialog.showMessageBox({ type: 'info', title: 'Экран игры',
        message: 'Подключите телевизор как отдельный (расширенный) экран.',
        detail: 'На MacBook остаётся приватная панель судьи. На телевизоре показывается только игровая сцена. Не используйте режим дублирования экранов.' });
    }
    powerSaveBlocker.start('prevent-display-sleep');
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]));
    app.on('activate', () => { if (!operatorWindow || operatorWindow.isDestroyed()) operatorWindow = makeWindow(`${info.url}/operator.html`, primary.workArea); });
  } catch (error) {
    dialog.showErrorBox('Не удалось запустить игру', error.message);
    app.quit();
  }
});
app.on('before-quit', () => server?.stop());
app.on('window-all-closed', () => app.quit());

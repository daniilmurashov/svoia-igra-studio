const { app, BrowserWindow } = require('electron');
const { startServer } = require('./server.js');

async function createWindow() {
  await startServer();

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'Своя Игра',
    webPreferences: {
      contextIsolation: true
    }
  });

  await win.loadURL('http://localhost:3000/tv.html');
}

app.whenReady().then(() => {
  createWindow().catch(console.error);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow().catch(console.error);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

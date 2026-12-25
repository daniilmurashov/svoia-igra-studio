const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static(path.join(__dirname, 'public')));

// Отдаём вопросы на экран ТВ
app.get('/api/questions', (req, res) => {
  const questionsPath = path.join(__dirname, 'questions.json');
  const data = fs.readFileSync(questionsPath, 'utf8');
  res.json(JSON.parse(data));
});

// In server.js (near the bottom)
const PORT = 3000;
function startServer() {
  return new Promise((resolve) => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`Сервер запущен! Открой на ТВ: http://<IP_твоего_Mac>:${PORT}/tv.html`);
      resolve();
    });
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { app, server, startServer };


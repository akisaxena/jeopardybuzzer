const express = require('express');
const http = require('http');
const path = require('path');
const os = require('os');
const fs = require('fs');
const multer = require('multer');
const QRCode = require('qrcode');
const gameStore = require('./gameStore');
const sessionStore = require('./sessionStore');
const progressStore = require('./progressStore');
const { WebSocketServer } = require('ws');
const state = require('./state');
const wsHandlers = require('./wsHandlers');

const PORT = process.env.PORT || 3000;
const bulbsPath = path.join(__dirname, '..', 'bulbs.json');
const bulbs = fs.existsSync(bulbsPath) ? JSON.parse(fs.readFileSync(bulbsPath, 'utf8')) : [];

function getLanIp() {
  if (process.env.LAN_IP) return process.env.LAN_IP;
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}
const app = express();
app.use(express.json({ limit: '32mb' }));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

app.use('/board', express.static(path.join(__dirname, '..', 'public', 'board')));
app.use('/host', express.static(path.join(__dirname, '..', 'public', 'host')));
app.use('/buzz', express.static(path.join(__dirname, '..', 'public', 'buzz')));
app.use('/editor', express.static(path.join(__dirname, '..', 'public', 'editor')));
app.use('/shared', express.static(path.join(__dirname, '..', 'public', 'shared')));
app.use('/progress', express.static(path.join(__dirname, '..', 'public', 'progress')));
// Location-based IDs also support standalone JSON files and non-slug folders.
app.get('/games/:id/images/:filename', (req, res, next) => {
  res.sendFile(req.params.filename, { root: path.resolve(gameStore.imageDirectory(req.params.id)), dotfiles: 'deny' },
    error => { if (error) next(error); });
});
app.use('/games', express.static(path.join(__dirname, '..', 'games')));

app.get('/api/progress', (req, res) => {
  res.json(progressStore.summary({ learner: req.query.learner }));
});

app.get('/api/plans', (req, res) => {
  res.json(progressStore.plans());
});

app.get('/api/bulbs', (req, res) => {
  res.json(bulbs);
});

app.get('/api/wifi', (req, res) => {
  const wifiPath = path.join(__dirname, '..', 'wifi.json');
  if (!fs.existsSync(wifiPath)) {
    res.json(null);
    return;
  }
  res.json(JSON.parse(fs.readFileSync(wifiPath, 'utf8')));
});

app.get('/api/server-info', (req, res) => {
  res.json({ buzzUrl: `http://${getLanIp()}:${PORT}/buzz` });
});

app.get('/api/qrcode', async (req, res) => {
  const data = req.query.data;
  if (!data) {
    res.status(400).json({ error: 'missing_data' });
    return;
  }
  try {
    const buffer = await QRCode.toBuffer(String(data), { type: 'png', width: 300, margin: 1 });
    res.set('Content-Type', 'image/png');
    res.send(buffer);
  } catch (e) {
    res.status(500).json({ error: 'qrcode_failed' });
  }
});

const upload = multer({ storage: multer.memoryStorage() });

app.post('/api/games/import', (req, res) => {
  res.json(gameStore.importGame(req.body));
});
app.get('/api/games/:id/export', (req, res) => {
  res.attachment(`${req.params.id}.json`).json(gameStore.exportGame(req.params.id));
});
app.post('/api/games/:id/duplicate', (req, res) => {
  const bundle = gameStore.exportGame(req.params.id);
  bundle.game.name += ' (copy)';
  res.json(gameStore.importGame(bundle));
});

function gameSummaries(games) {
  return games.map((g) => {
    const saved = sessionStore.load(g.id);
    return { id: g.id, name: g.name, hasSavedSession: Boolean(saved),
      source: g.source, savedAt: saved?.savedAt, teams: saved?.teams };
  });
}

app.get('/api/game-library', (req, res) => {
  const library = gameStore.scanGames();
  res.json({ ...library, games: gameSummaries(library.games) });
});

app.get('/api/games', (req, res) => {
  res.json(gameSummaries(gameStore.listGames()));
});

app.get('/api/games/:id', (req, res) => {
  try {
    res.json(gameStore.readGame(req.params.id));
  } catch (e) {
    res.status(404).json({ error: 'not_found' });
  }
});

app.post('/api/games', (req, res) => {
  const { name, categoryCount, questionCount } = req.body;
  const game = gameStore.createGame({ name, categoryCount, questionCount });
  res.json(game);
});

app.put('/api/games/:id', (req, res) => {
  gameStore.writeGame(req.params.id, req.body);
  res.json({ ok: true });
});

app.post('/api/games/:id/images', upload.single('image'), (req, res) => {
  if (!req.file) {
    res.json({ path: null });
    return;
  }
  const filename = `${Date.now()}-${path.basename(req.file.originalname)}`;
  const relativePath = gameStore.saveImage(req.params.id, filename, req.file.buffer);
  res.json({ path: relativePath });
});

app.use((error, req, res, next) => {
  res.status(error.status || 400).json({ error: error.message || 'Request failed.' });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
wsHandlers.attach(wss);
state.loadBulbs(bulbs);

server.listen(PORT, () => {
  console.log(`Jeopardy buzzer server running at http://localhost:${PORT}`);
  console.log(`Open on your home network: http://${getLanIp()}:${PORT}`);
});

module.exports = { app, server };

import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import express from 'express';
import { WebSocketServer } from 'ws';
import { TrackStore, defaultDataFile } from './store.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const TRACK_KEY = process.env.TRACK_KEY ?? 'troque-esta-chave';

const store = new TrackStore({ dataFile: process.env.DATA_FILE ?? defaultDataFile });
await store.load();

const app = express();
app.use(express.json({ limit: '32kb' }));
app.use(express.static(join(__dirname, '..', 'public')));

app.get('/s/:slug', (req, res) => res.sendFile(join(__dirname, '..', 'public', 'live.html')));

function requireKey(req, res, next) {
  const key = req.get('x-track-key') ?? req.query.key;
  if (key !== TRACK_KEY) return res.status(401).json({ error: 'chave inválida' });
  next();
}

function parsePoint(body) {
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return {
    lat,
    lon,
    at: Number.isFinite(Number(body.at)) ? Number(body.at) : Date.now(),
    speedKmh: Number.isFinite(Number(body.speedKmh)) ? Number(body.speedKmh) : null,
    accuracyM: Number.isFinite(Number(body.accuracyM)) ? Number(body.accuracyM) : null,
    battery: Number.isFinite(Number(body.battery)) ? Number(body.battery) : null
  };
}

app.get('/api/streams', (req, res) => res.json(store.list()));

app.get('/api/streams/:slug', (req, res) => {
  const snapshot = store.snapshot(req.params.slug);
  if (!snapshot) return res.status(404).json({ error: 'transmissão não encontrada' });
  res.json(snapshot);
});

app.post('/api/streams/:slug/start', requireKey, (req, res) => {
  res.json(store.snapshot(store.startRide(req.params.slug, { title: req.body?.title }).slug));
});

app.post('/api/streams/:slug/stop', requireKey, (req, res) => {
  const stream = store.stopRide(req.params.slug);
  if (!stream) return res.status(404).json({ error: 'transmissão não encontrada' });
  res.json(store.snapshot(stream.slug));
});

app.post('/api/streams/:slug/points', requireKey, (req, res) => {
  const point = parsePoint(req.body ?? {});
  if (!point) return res.status(400).json({ error: 'coordenadas inválidas' });
  store.addPoint(req.params.slug, point);
  res.json({ ok: true, viewers: viewerCount(req.params.slug) });
});

const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function viewerCount(slug) {
  let count = 0;
  for (const client of wss.clients) if (client.slug === slug && client.readyState === 1) count += 1;
  return count;
}

function broadcast(slug, payload) {
  const message = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.slug === slug && client.readyState === 1) client.send(message);
  }
}

wss.on('connection', (socket, req) => {
  const slug = new URL(req.url, 'http://localhost').searchParams.get('slug');
  socket.slug = slug;
  socket.send(JSON.stringify({ type: 'snapshot', stream: store.snapshot(slug) }));
  broadcast(slug, { type: 'viewers', viewers: viewerCount(slug) });
  socket.on('close', () => broadcast(slug, { type: 'viewers', viewers: viewerCount(slug) }));
});

store.onUpdate((slug, snapshot) => broadcast(slug, { type: 'snapshot', stream: snapshot }));

server.listen(PORT, () => {
  console.log(`RotaLive em http://localhost:${PORT}`);
});

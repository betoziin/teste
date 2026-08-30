import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { distanceMeters, reverseGeocode } from './geo.js';

const MIN_MOVE_M = 8;
const STOP_SPEED_KMH = 1.5;
const STOP_MIN_MS = 3 * 60 * 1000;
const GEOCODE_INTERVAL_MS = 45 * 1000;
const GEOCODE_MIN_MOVE_M = 120;

export class TrackStore {
  constructor({ dataFile }) {
    this.dataFile = dataFile;
    this.streams = new Map();
    this.listeners = new Set();
    this.saveTimer = null;
  }

  async load() {
    try {
      const raw = await readFile(this.dataFile, 'utf8');
      for (const stream of JSON.parse(raw)) {
        this.streams.set(stream.slug, stream);
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }

  onUpdate(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(slug) {
    const snapshot = this.snapshot(slug);
    for (const fn of this.listeners) fn(slug, snapshot);
  }

  get(slug) {
    return this.streams.get(slug);
  }

  ensure(slug, { title } = {}) {
    let stream = this.streams.get(slug);
    if (!stream) {
      stream = {
        slug,
        title: title ?? slug,
        live: false,
        startedAt: null,
        updatedAt: null,
        distanceM: 0,
        points: [],
        checkpoints: [],
        place: null,
        battery: null,
        geocodedAt: 0,
        geocodedFrom: null
      };
      this.streams.set(slug, stream);
    }
    if (title) stream.title = title;
    return stream;
  }

  startRide(slug, { title } = {}) {
    const stream = this.ensure(slug, { title });
    stream.live = true;
    stream.startedAt = Date.now();
    stream.updatedAt = null;
    stream.distanceM = 0;
    stream.points = [];
    stream.checkpoints = [];
    stream.place = null;
    stream.geocodedAt = 0;
    stream.geocodedFrom = null;
    this.persistLater();
    this.emit(slug);
    return stream;
  }

  stopRide(slug) {
    const stream = this.streams.get(slug);
    if (!stream) return null;
    stream.live = false;
    this.persistLater();
    this.emit(slug);
    return stream;
  }

  addPoint(slug, point) {
    const stream = this.ensure(slug);
    // horários de exibição e de duração usam o relógio do servidor; `at` é o do aparelho
    const receivedAt = Date.now();
    const last = stream.points.at(-1);
    const step = last ? distanceMeters(last, point) : 0;

    if (last && step < MIN_MOVE_M) {
      stream.updatedAt = receivedAt;
      stream.battery = point.battery ?? stream.battery;
      this.trackStop(stream, receivedAt);
      this.emit(slug);
      return stream;
    }

    stream.live = true;
    stream.startedAt ??= receivedAt;
    stream.distanceM += step;
    stream.points.push({
      lat: point.lat,
      lon: point.lon,
      at: point.at ?? receivedAt,
      receivedAt,
      speedKmh: point.speedKmh ?? null,
      accuracyM: point.accuracyM ?? null
    });
    stream.updatedAt = receivedAt;
    stream.battery = point.battery ?? stream.battery;
    stream.movingSince = receivedAt;

    if (stream.checkpoints.length === 0) {
      stream.checkpoints.push({ kind: 'start', at: receivedAt, lat: point.lat, lon: point.lon, label: null });
      this.labelCheckpoint(stream, stream.checkpoints[0]);
    }

    this.refreshPlace(stream);
    this.persistLater();
    this.emit(slug);
    return stream;
  }

  trackStop(stream, at) {
    const last = stream.points.at(-1);
    if (!last) return;
    const stillSince = stream.movingSince ?? last.receivedAt ?? last.at;
    if (at - stillSince < STOP_MIN_MS) return;
    const openStop = stream.checkpoints.at(-1);
    if (openStop?.kind === 'stop' && distanceMeters(openStop, last) < 50) {
      openStop.durationMs = at - openStop.at;
      return;
    }
    const stop = {
      kind: 'stop',
      at: stillSince,
      lat: last.lat,
      lon: last.lon,
      durationMs: at - stillSince,
      label: null
    };
    stream.checkpoints.push(stop);
    this.labelCheckpoint(stream, stop);
  }

  async labelCheckpoint(stream, checkpoint) {
    try {
      const { label } = await reverseGeocode(checkpoint);
      checkpoint.label = label;
      this.persistLater();
      this.emit(stream.slug);
    } catch {
      checkpoint.label = null;
    }
  }

  async refreshPlace(stream) {
    const last = stream.points.at(-1);
    if (!last) return;
    const movedEnough =
      !stream.geocodedFrom || distanceMeters(stream.geocodedFrom, last) > GEOCODE_MIN_MOVE_M;
    if (Date.now() - stream.geocodedAt < GEOCODE_INTERVAL_MS || !movedEnough) return;
    stream.geocodedAt = Date.now();
    stream.geocodedFrom = { lat: last.lat, lon: last.lon };
    try {
      stream.place = await reverseGeocode(last);
      this.emit(stream.slug);
    } catch {
      // mantém o último rótulo conhecido
    }
  }

  snapshot(slug) {
    const stream = this.streams.get(slug);
    if (!stream) return null;
    const last = stream.points.at(-1) ?? null;
    const speedKmh = last?.speedKmh ?? this.estimateSpeed(stream);
    return {
      slug: stream.slug,
      title: stream.title,
      live: stream.live,
      startedAt: stream.startedAt,
      updatedAt: stream.updatedAt,
      distanceM: Math.round(stream.distanceM),
      speedKmh: speedKmh == null ? null : Math.round(speedKmh * 10) / 10,
      battery: stream.battery,
      place: stream.place,
      position: last,
      points: stream.points.map((p) => [p.lat, p.lon]),
      checkpoints: stream.checkpoints
    };
  }

  estimateSpeed(stream) {
    const pts = stream.points.slice(-2);
    if (pts.length < 2) return null;
    const [a, b] = pts;
    const seconds = ((b.receivedAt ?? b.at) - (a.receivedAt ?? a.at)) / 1000;
    if (seconds <= 0) return null;
    return (distanceMeters(a, b) / seconds) * 3.6;
  }

  list() {
    return [...this.streams.values()].map((s) => ({
      slug: s.slug,
      title: s.title,
      live: s.live,
      updatedAt: s.updatedAt
    }));
  }

  persistLater() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persist().catch((err) => console.error('falha ao salvar trajetos:', err.message));
    }, 2000);
  }

  async persist() {
    await mkdir(dirname(this.dataFile), { recursive: true });
    await writeFile(this.dataFile, JSON.stringify([...this.streams.values()], null, 0));
  }
}

export const defaultDataFile = join(process.cwd(), 'data', 'streams.json');

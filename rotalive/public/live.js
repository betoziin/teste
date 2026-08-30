const slug = location.pathname.startsWith('/s/')
  ? decodeURIComponent(location.pathname.slice(3))
  : new URLSearchParams(location.search).get('slug') ?? 'demo';

const el = (id) => document.getElementById(id);
let stream = null;
let followCamera = true;

const map = L.map('map', { zoomControl: false, attributionControl: false }).setView([-14.24, -51.93], 4);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
L.control.zoom({ position: 'topright' }).addTo(map);
L.control.attribution({ position: 'bottomright', prefix: false })
  .addAttribution('© OpenStreetMap').addTo(map);

const line = L.polyline([], { color: '#4f46e5', weight: 6, opacity: .9, lineJoin: 'round' }).addTo(map);
const halo = L.circleMarker([0, 0], { radius: 26, color: '#4f46e5', weight: 2, fillColor: '#4f46e5', fillOpacity: .18 });
const dot = L.circleMarker([0, 0], { radius: 11, color: '#fff', weight: 3, fillColor: '#4f46e5', fillOpacity: 1 });
const startDot = L.circleMarker([0, 0], { radius: 7, color: '#fff', weight: 2, fillColor: '#9ca3af', fillOpacity: 1 });

map.on('dragstart zoomstart', () => { followCamera = false; });

function fmtDistance(meters) {
  if (meters == null) return '—';
  return meters < 1000
    ? `${meters} m`
    : `${(meters / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}

function fmtDuration(ms) {
  if (ms == null || ms < 0) return '—';
  const total = Math.floor(ms / 1000);
  const h = String(Math.floor(total / 3600)).padStart(2, '0');
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  return `${h}:${m}`;
}

function fmtClock(ts) {
  return ts ? new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—';
}

function fmtAgo(ts) {
  if (!ts) return 'sem dados';
  const secs = Math.round((Date.now() - ts) / 1000);
  if (secs < 60) return `atualizado há ${secs}s`;
  if (secs < 3600) return `atualizado há ${Math.floor(secs / 60)} min`;
  return `atualizado ${fmtClock(ts)}`;
}

function renderTimeline() {
  const steps = (stream.checkpoints ?? []).map((cp) => {
    const label = cp.label ?? `${cp.lat.toFixed(5)}, ${cp.lon.toFixed(5)}`;
    const detail = cp.kind === 'start'
      ? `${fmtClock(cp.at)} · início`
      : `${fmtClock(cp.at)} · parada ${Math.round((cp.durationMs ?? 0) / 60000)} min`;
    return { label, detail, on: false };
  });

  if (stream.position) {
    const label = stream.place?.label ?? `${stream.position.lat.toFixed(5)}, ${stream.position.lon.toFixed(5)}`;
    const detail = `${stream.live ? 'agora' : 'último ponto'} · ${fmtAgo(stream.updatedAt)}`;
    const previous = steps.at(-1);
    if (previous?.label === label) Object.assign(previous, { detail: `${previous.detail} · ${detail}`, on: true });
    else steps.push({ label, detail, on: true });
  }

  el('timeline').innerHTML = steps.length
    ? steps.map((s) => `<div class="step${s.on ? ' on' : ''}"><i></i><div><b>${s.label}</b><span>${s.detail}</span></div></div>`).join('')
    : '<div class="step"><i></i><div><span>Aguardando primeiro ponto de GPS…</span></div></div>';
}

function render() {
  if (!stream) return;
  el('title').textContent = stream.title ?? stream.slug;
  el('subtitle').textContent = [stream.place?.city, stream.battery != null ? `bateria ${stream.battery}%` : null]
    .filter(Boolean).join(' · ') || 'IRL ao vivo';

  const badge = el('badge');
  badge.textContent = stream.live ? 'LIVE' : 'OFF';
  badge.classList.toggle('off', !stream.live);

  el('kpi-dist').textContent = fmtDistance(stream.distanceM);
  el('kpi-speed').textContent = stream.speedKmh == null ? '—' : `${stream.speedKmh.toLocaleString('pt-BR')} km/h`;
  el('kpi-time').textContent = stream.startedAt ? fmtDuration((stream.updatedAt ?? Date.now()) - stream.startedAt) : '—';

  const stale = !stream.updatedAt || Date.now() - stream.updatedAt > 60000;
  el('gps').classList.toggle('stale', stale);
  el('gps-text').textContent = stream.position
    ? `GPS ${stale ? 'sem sinal' : 'ativo'} · precisão ${Math.round(stream.position.accuracyM ?? 0)} m`
    : 'aguardando GPS do celular';

  el('bar-start').textContent = fmtClock(stream.startedAt);
  const pct = stream.live ? 100 : 100;
  el('bar-fill').style.width = `${pct}%`;
  el('bar-knob').style.left = `${pct}%`;

  const path = stream.points ?? [];
  line.setLatLngs(path);
  if (path.length) {
    startDot.setLatLng(path[0]).addTo(map);
    const last = path.at(-1);
    halo.setLatLng(last).addTo(map);
    dot.setLatLng(last).addTo(map);
    if (followCamera) {
      if (path.length === 1) map.setView(last, 16);
      else map.fitBounds(line.getBounds(), { padding: [70, 70], maxZoom: 16 });
    }
  }
  renderTimeline();
}

function toast(text) {
  const node = el('toast');
  node.textContent = text;
  node.classList.add('show');
  setTimeout(() => node.classList.remove('show'), 2200);
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const socket = new WebSocket(`${proto}://${location.host}/ws?slug=${encodeURIComponent(slug)}`);
  socket.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'snapshot' && msg.stream) {
      stream = msg.stream;
      render();
    }
    if (msg.type === 'viewers') el('kpi-viewers').textContent = msg.viewers.toLocaleString('pt-BR');
  });
  socket.addEventListener('close', () => {
    el('gps-text').textContent = 'reconectando…';
    setTimeout(connect, 2000);
  });
}

el('share').addEventListener('click', async () => {
  const url = `${location.origin}/s/${encodeURIComponent(slug)}`;
  if (navigator.share) {
    try { await navigator.share({ title: 'Trajeto ao vivo', url }); return; } catch { /* segue pro clipboard */ }
  }
  await navigator.clipboard.writeText(url);
  toast('Link copiado!');
});

el('download').addEventListener('click', () => {
  if (!stream?.points?.length) return toast('Nenhum ponto para exportar');
  const geojson = {
    type: 'Feature',
    properties: { slug: stream.slug, title: stream.title, distanceM: stream.distanceM },
    geometry: { type: 'LineString', coordinates: stream.points.map(([lat, lon]) => [lon, lat]) }
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(geojson)], { type: 'application/geo+json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${stream.slug}-trajeto.geojson`;
  a.click();
  URL.revokeObjectURL(url);
});

setInterval(render, 5000);
connect();

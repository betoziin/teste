const el = (id) => document.getElementById(id);
const GPS_ERRORS = {
  1: 'permissão de localização negada',
  2: 'posição indisponível',
  3: 'tempo esgotado esperando o GPS'
};
const store = {
  get slug() { return localStorage.getItem('rotalive.slug') ?? 'beto'; },
  get key() { return localStorage.getItem('rotalive.key') ?? ''; },
  get interval() { return localStorage.getItem('rotalive.interval') ?? '5'; },
  save(slug, key, interval) {
    localStorage.setItem('rotalive.slug', slug);
    localStorage.setItem('rotalive.key', key);
    localStorage.setItem('rotalive.interval', interval);
  }
};

el('slug').value = store.slug;
el('key').value = store.key;
el('interval').value = store.interval;
syncLink();

let watchId = null;
let sendTimer = null;
let lastPosition = null;
let wakeLock = null;

function log(text) {
  const time = new Date().toLocaleTimeString('pt-BR');
  el('log').insertAdjacentHTML('afterbegin', `${time} · ${text}<br>`);
}

function setState(text, kind = '') {
  el('state').className = `state ${kind}`;
  el('state-text').textContent = text;
}

function syncLink() {
  const slug = el('slug').value.trim() || 'beto';
  el('viewer-link').href = `/s/${encodeURIComponent(slug)}`;
  el('viewer-link').textContent = `/s/${slug}`;
}

el('slug').addEventListener('input', syncLink);

async function api(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-track-key': el('key').value },
    body: JSON.stringify(body ?? {})
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
  return res.json();
}

async function batteryLevel() {
  try {
    const battery = await navigator.getBattery?.();
    return battery ? Math.round(battery.level * 100) : null;
  } catch {
    return null;
  }
}

async function sendPosition() {
  if (!lastPosition) return;
  const { coords, timestamp } = lastPosition;
  try {
    await api(`/api/streams/${encodeURIComponent(el('slug').value.trim())}/points`, {
      lat: coords.latitude,
      lon: coords.longitude,
      at: timestamp,
      speedKmh: coords.speed == null ? null : Math.max(0, coords.speed * 3.6),
      accuracyM: coords.accuracy,
      battery: await batteryLevel()
    });
    setState('Transmitindo', 'on');
    log(`enviado ${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)} (±${Math.round(coords.accuracy)} m)`);
  } catch (err) {
    setState(`Erro: ${err.message}`, 'err');
    log(`falha ao enviar: ${err.message}`);
  }
}

async function start() {
  const slug = el('slug').value.trim();
  const key = el('key').value;
  const seconds = Math.min(120, Math.max(2, Number(el('interval').value) || 5));
  if (!slug || !key) return setState('Preencha slug e chave', 'err');
  if (!navigator.geolocation) return setState('Este navegador não tem GPS', 'err');

  store.save(slug, key, String(seconds));

  try {
    await api(`/api/streams/${encodeURIComponent(slug)}/start`, { title: slug });
  } catch (err) {
    return setState(`Erro: ${err.message}`, 'err');
  }

  setState('Buscando GPS…');
  watchId = navigator.geolocation.watchPosition(
    (position) => { lastPosition = position; },
    (err) => {
      const reason = err.message || GPS_ERRORS[err.code] || `código ${err.code}`;
      setState(`GPS: ${reason}`, 'err');
      log(`erro de GPS: ${reason}`);
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
  );
  sendTimer = setInterval(sendPosition, seconds * 1000);
  sendPosition();

  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* opcional */ }

  el('start').style.display = 'none';
  el('stop').style.display = 'block';
  log(`transmissão "${slug}" iniciada, enviando a cada ${seconds}s`);
}

async function stop() {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  clearInterval(sendTimer);
  watchId = null;
  sendTimer = null;
  await wakeLock?.release?.().catch(() => {});
  wakeLock = null;
  try {
    await api(`/api/streams/${encodeURIComponent(el('slug').value.trim())}/stop`);
    log('transmissão encerrada');
  } catch (err) {
    log(`falha ao encerrar: ${err.message}`);
  }
  setState('Parado');
  el('start').style.display = 'block';
  el('stop').style.display = 'none';
}

el('start').addEventListener('click', start);
el('stop').addEventListener('click', stop);

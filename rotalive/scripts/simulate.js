// Simula um celular caminhando por um trajeto, útil pra testar sem sair de casa:
//   TRACK_KEY=minha-chave npm run simulate -- beto
const slug = process.argv[2] ?? 'demo';
const base = process.env.BASE_URL ?? 'http://localhost:3000';
const key = process.env.TRACK_KEY ?? 'troque-esta-chave';
const stepSeconds = Number(process.env.STEP_SECONDS ?? 2);

const ROUTE = [
  [-23.561414, -46.655881], [-23.5625, -46.6572], [-23.5641, -46.6589],
  [-23.5662, -46.6605], [-23.5684, -46.6619], [-23.5709, -46.6628],
  [-23.5732, -46.6636], [-23.5758, -46.6642], [-23.5781, -46.6654],
  [-23.5804, -46.6671], [-23.5822, -46.6693], [-23.5839, -46.6715],
  [-23.5854, -46.6739], [-23.5866, -46.6764], [-23.5875, -46.6791]
];

function interpolate(route, perSegment = 6) {
  const out = [];
  for (let i = 0; i < route.length - 1; i += 1) {
    for (let s = 0; s < perSegment; s += 1) {
      const t = s / perSegment;
      out.push([
        route[i][0] + (route[i + 1][0] - route[i][0]) * t,
        route[i][1] + (route[i + 1][1] - route[i][1]) * t
      ]);
    }
  }
  out.push(route.at(-1));
  return out;
}

async function post(path, body) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-track-key': key },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`${path} -> ${res.status} ${await res.text()}`);
  return res.json();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await post(`/api/streams/${slug}/start`, { title: slug });
console.log(`simulando "${slug}" em ${base}/s/${slug}`);

for (const [lat, lon] of interpolate(ROUTE)) {
  await post(`/api/streams/${slug}/points`, {
    lat,
    lon,
    speedKmh: 12 + Math.random() * 5,
    accuracyM: 5 + Math.random() * 4,
    battery: 78
  });
  process.stdout.write('.');
  await sleep(stepSeconds * 1000);
}

console.log('\nfim do trajeto simulado');

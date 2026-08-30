const EARTH_RADIUS_M = 6371000;

export function distanceMeters(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export async function reverseGeocode({ lat, lon }) {
  const url = new URL('https://nominatim.openstreetmap.org/reverse');
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lon));
  url.searchParams.set('zoom', '17');
  url.searchParams.set('accept-language', 'pt-BR');

  const res = await fetch(url, {
    headers: { 'User-Agent': 'RotaLive/0.1 (IRL stream tracker)' },
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) throw new Error(`nominatim ${res.status}`);
  const data = await res.json();
  const a = data.address ?? {};
  const place =
    a.attraction ?? a.park ?? a.leisure ?? a.building ?? a.shop ?? a.road ?? a.suburb;
  const area = a.suburb ?? a.city_district ?? a.town ?? a.city;
  return {
    label: [place, area].filter(Boolean).join(' · ') || data.display_name,
    city: [a.city ?? a.town ?? a.municipality, a.state].filter(Boolean).join(' · ')
  };
}

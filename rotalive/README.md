# RotaLive

Rastreamento de trajeto em tempo real para streams IRL: o celular do streamer envia a posição
por GPS e os viewers acompanham o mapa, o trajeto percorrido e as estatísticas num link público.

## Como funciona

- **`/track.html`** — página que fica aberta no celular durante a live. Usa `geolocation.watchPosition`
  e envia a posição pro servidor no intervalo escolhido (autenticado por `TRACK_KEY`).
- **`/s/:slug`** — página pública do viewer. Recebe atualizações por WebSocket e desenha posição atual,
  trajeto, distância, velocidade, tempo na rua, bateria e timeline com paradas.
- **servidor** — Express + `ws`. Mantém o trajeto em memória, salva em `data/streams.json` e faz
  geocodificação reversa (Nominatim) pra mostrar o nome do lugar.

## Rodando local

```bash
npm install
TRACK_KEY=minha-chave npm start        # http://localhost:3000
TRACK_KEY=minha-chave npm run simulate -- beto   # trajeto simulado, sem sair de casa
```

Variáveis de ambiente:

| variável | padrão | descrição |
| --- | --- | --- |
| `PORT` | `3000` | porta HTTP |
| `TRACK_KEY` | `troque-esta-chave` | chave que autoriza o envio de posições |
| `DATA_FILE` | `data/streams.json` | onde o trajeto é persistido |

## API

| rota | descrição |
| --- | --- |
| `POST /api/streams/:slug/start` | inicia um trajeto novo (zera pontos) |
| `POST /api/streams/:slug/points` | envia `{lat, lon, at, speedKmh, accuracyM, battery}` |
| `POST /api/streams/:slug/stop` | encerra o trajeto |
| `GET /api/streams/:slug` | snapshot atual em JSON |
| `GET /api/streams` | lista transmissões |
| `WS /ws?slug=:slug` | snapshots em tempo real + contagem de viewers |

Rotas de escrita exigem o header `x-track-key`.

## Publicando

Geolocalização no navegador exige HTTPS (exceto `localhost`), então o deploy precisa de domínio com
TLS — qualquer host que rode Node com WebSocket serve (Fly.io, Render, Railway, VPS com Caddy/Nginx).

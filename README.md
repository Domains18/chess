# PulseChess — Online Multiplayer Chess (C++20 Engine)

Real-time multiplayer chess built with:
- **`engine/` (C++20 binary)**: Authoritative FIDE chess rules (castling, en passant + horizontal pin legality, promotions, check/checkmate/stalemate, insufficient material, 50-move, threefold repetition), time-control presets & custom settings validator, SAN generator, clock math, and FIDE ELO calculator. Runs over persistent NDJSON-over-stdio (`--serve`) or single-shot CLI (`--cmd '<json>'`).
- **`server/` (FastAPI + WebSockets + SQLAlchemy)**: Instant matchmaking queue, private shareable invite rooms, spectator mode, live clock timeout enforcement, reconnection support, and player ELO/history persistence (PostgreSQL in Docker, SQLite fallback locally).
- **`client/` (React + Redux Toolkit + Tailwind CSS)**: Instant-play lobby with C++-sourced time presets & custom rules, live SVG chessboard with legal-move highlights, promotion picker, board flip, synced clocks, draw offers, resign, rematch, and game history.

## Run Locally (without Docker)

1. **Build & test the C++20 engine:**
   ```bash
   make -C engine test
   ```
2. **Start the FastAPI backend:**
   ```bash
   cd server
   ../.venv/bin/uvicorn main:app --host 0.0.0.0 --port 8080 --reload
   ```
3. **Start the React frontend:**
   ```bash
   cd client
   pnpm install && pnpm dev
   ```
   Open `http://localhost:5173` in two browser tabs (or incognito windows) to match instantly!

## Run with Docker

```bash
docker compose up --build
```
The app is served at `http://localhost:3000` (nginx proxies both `/api/` and `/ws/` to the backend with WebSocket upgrade headers).

## Play Over the Internet

The client automatically detects `https://` and upgrades WebSockets to `wss://`, so you can expose port `3000` directly over any HTTPS tunnel or reverse proxy:
- **Cloudflare Tunnel (quickest, no port forwarding):**
  ```bash
  cloudflared tunnel --url http://localhost:3000
  ```
- **ngrok:**
  ```bash
  ngrok http 3000
  ```
- **Production server:** Deploy `docker-compose.yaml` behind Caddy/Nginx/Traefik with TLS and share your domain URL (or a `?join=ROOMCODE` link for instant private games).

## Running Tests

- **C++ engine unit tests (perft, rules, settings, ELO):**
  ```bash
  make -C engine test
  ```
- **Backend integration tests (real C++ binary + WebSockets):**
  ```bash
  cd server && ../.venv/bin/python -m unittest discover -s tests -v
  ```
- **Frontend typecheck & build:**
  ```bash
  cd client && pnpm run build
  ```

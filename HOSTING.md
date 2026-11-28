# HEARTLAND 26 — Free Multiplayer Hosting Guide

HEARTLAND 26 includes a **Triple-Transport Multiplayer Engine** (`js/multiplayer.js` + `server.js`) so you can host multiplayer sessions with **45m Proximity Voice Chat** for **$0/month** in four ways:

---

## Option 1: 100% Free Static Hosting + Built-in Global WebRTC P2P (GitHub Pages / Cloudflare Pages / Netlify)
Even without running a Node.js server, HEARTLAND 26 includes a **Serverless Global WebRTC P2P Room Mesh** (powered by WebRTC DataChannels + public PeerJS signaling & Google STUN servers).

1. Push or drag-and-drop this project folder to any free static host:
   - **GitHub Pages** (`Settings -> Pages -> Deploy from branch`)
   - **Cloudflare Pages** or **Netlify Drop** (`app.netlify.com/drop`)
   - **Vercel** or **itch.io**
2. Select **HEARTLAND RP** or **BATTLEFIELD CONQUEST**, then choose **HOST** and enter a session name.
3. Friends select the same mode, choose **JOIN GAME**, select an active session, and pick a team (or an RP role).
4. Existing room-code invites are still available under **SESSION OPTIONS / INVITES**.

The first connected browser provides a temporary PeerJS session directory; hosts refresh their listing while playing. The static-host directory is peer-to-peer rather than persistent: if all browsers providing it close, active hosts republish when the next directory peer connects. For a continuously available directory, run the Node server or use a hosted WebSocket deployment.

---

## Option 2: Free Cloud WebSocket Server (Render.com / Koyeb / Fly.io Free Tier)
To host the dedicated Node.js HTTP + WebSocket server (`server.js`) in the cloud 24/7 for free:

1. Push this repo to GitHub.
2. Go to [Render.com](https://render.com) -> **New +** -> **Blueprint** (or **Web Service**) and select your repo.
3. Render automatically detects `render.yaml` (`plan: free`, `startCommand: node server.js`, `healthCheckPath: /healthz`).
4. Once deployed, players can create and browse named sessions using the server's live session directory. Direct room-code links remain supported; clients sync over `wss://` WebSockets + P2P fallback.

---

## Option 3: Instant Free Public Tunnel from Your PC (No Account Needed)
Want friends across the internet to join the server running on your own computer right now?

1. Start the game server:
   ```bash
   npm start
   ```
2. In a second terminal, expose port `8080` over a free public HTTPS/WSS tunnel:
   - **Cloudflare Quick Tunnel (Recommended, fast & free):**
     ```bash
     npm run host:cloudflare
     ```
   - **Or LocalTunnel:**
     ```bash
     npm run host:tunnel
     ```
3. Copy the generated `https://....trycloudflare.com` (or `.loca.lt`) URL, append `/?room=KC-2026`, and send it to your friends!

---

## Option 4: Local Wi-Fi / LAN Party
When you run `node server.js`, it binds to `0.0.0.0:8080` and automatically detects your local LAN IP (displayed in the terminal and inside the in-game **SESSIONS** modal):
- Anyone on the same Wi-Fi/LAN can open `http://<YOUR-LAN-IP>:8080/?room=KC-2026` in their browser to join immediately.

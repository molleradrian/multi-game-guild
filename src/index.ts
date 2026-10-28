import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import http from 'node:http';
import { GuildManager } from './guild.js';

const PORT = Number(process.env.PORT) || 3023;
const guild = new GuildManager();

async function probeGameStatus(port: number, healthPath: string): Promise<'ONLINE' | 'STANDBY'> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch(`http://127.0.0.1:${port}${healthPath}`, { signal: controller.signal });
    clearTimeout(timer);
    return res.status >= 200 && res.status < 500 ? 'ONLINE' : 'STANDBY';
  } catch {
    clearTimeout(timer);
    return 'STANDBY';
  }
}

function renderDashboardHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AETHERIUM // Multi-Game Guild & Arcade Command Deck</title>
  <script src="/vendor/tailwindcss.js"></script>
  <link href="https://fonts.googleapis.com/css2?family=Orbitron:wght@500;700;900&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet">
  <style>
    body { background: #020617; color: #f8fafc; font-family: 'JetBrains Mono', monospace; }
    .orbitron { font-family: 'Orbitron', sans-serif; }
  </style>
</head>
<body class="min-h-screen bg-slate-950 text-slate-100 p-6">
  <div class="max-w-7xl mx-auto space-y-6">
    <header class="flex flex-wrap items-center justify-between gap-4 border-b border-cyan-500/30 pb-5">
      <div>
        <div class="flex items-center gap-3">
          <span class="px-2.5 py-1 rounded bg-cyan-950 text-cyan-300 border border-cyan-500/40 text-xs font-bold orbitron">PORT 3023</span>
          <h1 class="orbitron text-2xl md:text-3xl font-black tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-sky-300 to-purple-400">
            AETHERIUM MULTI-GAME GUILD // ARCADE MATRIX
          </h1>
        </div>
        <p class="text-xs text-slate-400 mt-1">Unified 9-Game Constellation Launcher, Live Telemetry Bridge & Sovereign Pilot Registry</p>
      </div>
      <div class="flex items-center gap-3">
        <div id="pilotBadge" class="bg-slate-900/90 border border-purple-500/40 rounded-xl px-4 py-2 text-xs">
          <div class="text-purple-300 font-bold orbitron">PILOT: AETH-PRIME</div>
          <div class="text-emerald-400" id="pilotXp">14,850 XP ● Sovereign Architect</div>
        </div>
        <button onclick="refreshMatrix()" class="bg-cyan-600 hover:bg-cyan-500 text-slate-950 font-bold orbitron text-xs px-4 py-2.5 rounded-xl transition cursor-pointer">
          REFRESH FLEET
        </button>
      </div>
    </header>

    <section class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" id="gamesGrid">
      <div class="text-slate-400 text-sm">Scanning 9 Aetherium Game Nodes...</div>
    </section>

    <section class="bg-slate-900/70 border border-slate-800 rounded-2xl p-5">
      <div class="flex items-center justify-between mb-3">
        <h2 class="orbitron text-sm font-bold text-cyan-300">LIVE CROSS-GAME TELEMETRY FEED</h2>
        <span class="text-[11px] text-slate-400">Synced with Mazelet (3014) & Sky Metropolis (3015)</span>
      </div>
      <div id="telemetryList" class="space-y-2 text-xs max-h-56 overflow-y-auto"></div>
    </section>
  </div>

  <script>
    async function refreshMatrix() {
      const res = await fetch('/api/games');
      const data = await res.json();
      if (data.members && data.members[0]) {
        document.getElementById('pilotXp').innerText = data.members[0].xp.toLocaleString() + ' XP ● ' + data.members[0].rank;
      }
      const grid = document.getElementById('gamesGrid');
      grid.innerHTML = data.games.map(g => {
        const isOnline = g.status === 'ONLINE';
        return \`
          <div class="bg-slate-900/90 border rounded-2xl p-4 flex flex-col justify-between transition hover:scale-[1.01]" style="border-color: \${g.color}55">
            <div>
              <div class="flex items-center justify-between gap-2 mb-2">
                <span class="text-2xl">\${g.icon}</span>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded border \${isOnline ? 'bg-emerald-950 text-emerald-300 border-emerald-500/40' : 'bg-amber-950 text-amber-300 border-amber-500/40'}">
                  ● \${g.status} (:\${g.port})
                </span>
              </div>
              <h3 class="orbitron text-sm font-bold text-white">\${g.name}</h3>
              <div class="text-[11px] font-semibold mb-2" style="color: \${g.color}">\${g.subtitle}</div>
              <p class="text-xs text-slate-400 leading-relaxed mb-4">\${g.description}</p>
            </div>
            <div class="flex items-center justify-between pt-3 border-t border-slate-800">
              <span class="text-[10px] text-slate-400">\${g.genre}</span>
              <div class="flex gap-2">
                <button onclick="pulseGame('\${g.id}', '\${g.name}')" class="text-[10px] px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/30 cursor-pointer">
                  SYNC +100 XP
                </button>
                <a href="\${g.endpoint}" target="_blank" class="text-[10px] font-bold orbitron px-3 py-1 rounded text-slate-950" style="background: \${g.color}">
                  LAUNCH ↗
                </a>
              </div>
            </div>
          </div>
        \`;
      }).join('');

      const tList = document.getElementById('telemetryList');
      tList.innerHTML = (data.telemetry || []).map(t => \`
        <div class="flex items-center justify-between bg-slate-950/80 border border-slate-800/80 px-3 py-2 rounded-lg">
          <div>
            <span class="text-cyan-400 font-bold">[\${t.gameId.toUpperCase()}]</span>
            <span class="text-slate-300 ml-2">\${t.summary}</span>
          </div>
          <span class="text-emerald-400 font-bold">+\${t.xpAwarded} XP</span>
        </div>
      \`).join('');
    }

    async function pulseGame(gameId, gameName) {
      await fetch('/api/telemetry/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameId,
          pilot: 'AETH-PRIME',
          eventType: 'GUILD_UPLINK',
          summary: 'Synchronized guild telemetry beacon with ' + gameName,
          xpAwarded: 100
        })
      });
      refreshMatrix();
    }

    refreshMatrix();
    setInterval(refreshMatrix, 8000);
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Content-Security-Policy', 'frame-ancestors *');
  res.setHeader('X-Frame-Options', 'ALLOWALL');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const url = (req.url || '/').split('?')[0];

  if (url.startsWith('/vendor/')) {
    const filePath = path.join(__dirname, '..', 'public', url);
    if (fs.existsSync(filePath)) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      return fs.createReadStream(filePath).pipe(res);
    }
  }

  if (url === '/api/health' || url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      status: 'ok',
      service: 'multi-game-guild',
      registeredGames: guild.getGames().length,
      port: PORT
    }));
  }

  if (url === '/api/games' && req.method === 'GET') {
    const games = guild.getGames();
    const enriched = await Promise.all(
      games.map(async (g) => ({
        ...g,
        status: await probeGameStatus(g.port, g.healthPath)
      }))
    );
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      status: 'ok',
      games: enriched,
      members: guild.getMembers(),
      telemetry: guild.getTelemetryFeed()
    }));
  }

  if (url === '/api/telemetry/sync' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      try {
        const parsed = JSON.parse(body || '{}');
        const evt = guild.recordTelemetry({
          gameId: parsed.gameId || 'mazelet',
          pilot: parsed.pilot || 'AETH-PRIME',
          eventType: parsed.eventType || 'GUILD_SYNC',
          summary: parsed.summary || 'Cross-game telemetry synchronized',
          xpAwarded: Number(parsed.xpAwarded) || 100
        });
        // Forward pulse to Sky Metropolis (3015)
        fetch('http://127.0.0.1:3015/api/telemetry/pulse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'observer_mint',
            magnitude: 90.0,
            telemetryData: `GUILD_SYNC [${evt.gameId.toUpperCase()}]: ${evt.summary}`,
            source: 'Multi-Game Guild Hub (3023)'
          })
        }).catch(() => {});

        // Forward kinetic pulse to Arcade City (3014)
        fetch('http://127.0.0.1:3014/api/fleet/arcade-city/stomp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pedalForce: 92.5,
            sourceNode: `guild-${evt.gameId}`,
            pulseTag: `GUILD_SYNC_${evt.gameId.toUpperCase()}`
          })
        }).catch(() => {});

        // Arbitrate Game Master Quest Progress
        fetch('http://127.0.0.1:3014/api/fleet/gamemaster/progress-quest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actionType: 'GUILD_SYNC',
            value: 1,
            context: { gameId: evt.gameId, pilot: evt.pilot, xp: evt.xpAwarded }
          })
        }).catch(() => {});
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, event: evt }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(renderDashboardHtml());
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`=== Aetherium Multi-Game Guild Hub online at http://localhost:${PORT} ===`);
});

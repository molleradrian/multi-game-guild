import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import http from 'node:http';
import { GuildManager } from './guild.js';
import { SubscriptionFilter } from './telemetry-bus.js';
import { WorldbuildingPillar, TelemetryEventType } from 'aetherium-shared-types';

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
      port: PORT,
      economy: {
        inventoryCount: guild.getInventory().length
      }
    }));
  }

  if (url === '/api/economy/inventory' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      status: 'ok',
      inventory: guild.getInventory(),
      timestamp: new Date().toISOString()
    }));
  }

  if (url === '/api/economy/deposit' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const item = JSON.parse(body || '{}');
        if (!item.id || !item.name) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Item id and name are required' }));
        }
        const saved = guild.addInventoryItem({
          id: item.id,
          name: item.name,
          category: item.category || 'botany',
          quantity: Number(item.quantity) || 1,
          quality: item.quality || 'Common',
          sourceGame: item.sourceGame || 'seedlands',
          timestamp: new Date().toISOString()
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: true, item: saved, inventory: guild.getInventory() }));
      } catch (err: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: err?.message || 'Invalid JSON' }));
      }
    });
    return;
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

  // Subscribe to telemetry events (POST)
  if (url === '/api/telemetry/subscribe' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        const filter: SubscriptionFilter = {};
        if (parsed.pillars && Array.isArray(parsed.pillars)) {
          filter.pillars = parsed.pillars;
        }
        if (parsed.eventTypes && Array.isArray(parsed.eventTypes)) {
          filter.eventTypes = parsed.eventTypes;
        }
        const subscriberId = parsed.subscriberId || `http-${Date.now()}`;
        const bus = guild.getTelemetryBus();

        // Return buffered events matching the filter and confirm subscription
        const buffered = bus.getBufferedEvents(filter);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          subscriberId,
          filter,
          bufferedEvents: buffered,
          bufferedCount: buffered.length,
          totalSubscribers: bus.getSubscriberCount(),
          note: 'For real-time streaming, connect via WebSocket: ws://localhost:3023/ws/telemetry'
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // Get buffered telemetry events with optional filter (GET)
  if (url.startsWith('/api/telemetry/events') && req.method === 'GET') {
    const bus = guild.getTelemetryBus();
    const fullUrl = req.url || '/';
    const searchParams = new URL(fullUrl, `http://localhost:${PORT}`).searchParams;
    const pillarsParam = searchParams.get('pillars');
    const eventTypesParam = searchParams.get('eventTypes');

    const filter: SubscriptionFilter = {};
    if (pillarsParam) {
      filter.pillars = pillarsParam.split(',').map(p => p.trim()) as WorldbuildingPillar[];
    }
    if (eventTypesParam) {
      filter.eventTypes = eventTypesParam.split(',').map(e => e.trim()) as TelemetryEventType[];
    }

    const events = filter.pillars || filter.eventTypes
      ? bus.getBufferedEvents(filter)
      : bus.getAllBufferedEvents();

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      status: 'ok',
      events,
      count: events.length,
      subscriberCount: bus.getSubscriberCount()
    }));
  }

  // Resolve pillar for a game ID (GET)
  if (url.startsWith('/api/telemetry/pillar') && req.method === 'GET') {
    const fullUrl = req.url || '/';
    const searchParams = new URL(fullUrl, `http://localhost:${PORT}`).searchParams;
    const gameId = searchParams.get('gameId');

    if (!gameId) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'gameId query parameter is required' }));
    }

    const pillar = guild.resolvePillar(gameId);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ gameId, pillar }));
  }

  // ============================================================================
  // Cross-Pillar Endpoints — Phase 4
  // ============================================================================

  // Memory → 3D: World state snapshot for Seedlands and other 3D vessels
  // Contract: Section 4.1 (Memory & Knowledge ↔ Cross-Platform 3D)
  if (url === '/api/world/state' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      try {
        const parsed = JSON.parse(body || '{}');
        const worldState = guild.buildWorldState();
        
        // If a target vessel is specified, forward the world state to it
        if (parsed.targetVessel) {
          const targetPort = parsed.targetPort || 3029;
          try {
            await fetch(`http://127.0.0.1:${targetPort}/api/world/state`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(worldState)
            }).catch(() => {});
          } catch {}
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          worldState,
          targetVessel: parsed.targetVessel || null,
          forwarded: !!parsed.targetVessel
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // Memory → 3D: GET world state without forwarding
  if (url === '/api/world/state' && req.method === 'GET') {
    const worldState = guild.buildWorldState();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      worldState
    }));
  }

  // VFX → Memory: Catalog a shader, audio, or biological asset
  // Contract: Section 4.5 (Visual Effects ↔ Memory & Knowledge)
  if (url === '/api/codex/asset' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        if (!parsed.assetType || !parsed.sourceVessel) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'assetType and sourceVessel are required' }));
        }
        const asset = guild.catalogAsset({
          assetType: parsed.assetType,
          shaderCode: parsed.shaderCode,
          metadata: parsed.metadata || {},
          sourceVessel: parsed.sourceVessel
        });
        res.writeHead(201, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          asset,
          totalAssets: guild.getAssets().length
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // Get cataloged assets
  if (url === '/api/codex/asset' && req.method === 'GET') {
    const fullUrl = req.url || '/';
    const searchParams = new URL(fullUrl, `http://localhost:${PORT}`).searchParams;
    const assetType = searchParams.get('assetType');
    
    let assets = guild.getAssets();
    if (assetType) {
      assets = assets.filter(a => a.assetType === assetType);
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      assets,
      count: assets.length
    }));
  }

  // Memory → VFX: Get biological patterns for AetherGrow
  // Contract: Section 4.5 (Visual Effects ↔ Memory & Knowledge)
  if (url === '/api/codex/biology' && req.method === 'GET') {
    const patterns = guild.getBiologicalPatterns();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      biologicalPatterns: patterns,
      count: patterns.length
    }));
  }

  // Memory → Agents: Get canon lore for quest generation
  // Contract: Section 4.4 (Autonomous Agents ↔ Memory & Knowledge)
  if (url === '/api/canon/lore' && req.method === 'GET') {
    const fullUrl = req.url || '/';
    const searchParams = new URL(fullUrl, `http://localhost:${PORT}`).searchParams;
    const category = searchParams.get('category');
    
    const lore = guild.getCanonLore(category || undefined);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      loreEntries: lore,
      count: lore.length,
      category: category || 'all'
    }));
  }

  // Add canon lore entry
  if (url === '/api/canon/lore' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        if (!parsed.title || !parsed.text) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'title and text are required' }));
        }
        const lore = guild.addCanonLore({
          title: parsed.title,
          text: parsed.text,
          category: parsed.category || 'general'
        });
        res.writeHead(201, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          lore,
          totalLore: guild.getCanonLore().length
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // ============================================================================
  // Phase 5: Persistence & Subscription Callbacks
  // ============================================================================

  // Get telemetry persistence statistics
  if (url === '/api/telemetry/stats' && req.method === 'GET') {
    const stats = guild.getTelemetryStats();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      stats,
      persistence: 'sqlite'
    }));
  }

  // Query persisted telemetry events from SQLite
  if (url.startsWith('/api/telemetry/persisted') && req.method === 'GET') {
    const fullUrl = req.url || '/';
    const searchParams = new URL(fullUrl, `http://localhost:${PORT}`).searchParams;
    const limit = searchParams.get('limit');
    const pillarsParam = searchParams.get('pillars');
    const eventTypesParam = searchParams.get('eventTypes');
    const sourceVessel = searchParams.get('sourceVessel');

    const events = guild.queryPersistedEvents({
      limit: limit ? Number(limit) : 50,
      pillars: pillarsParam ? pillarsParam.split(',') : undefined,
      eventTypes: eventTypesParam ? eventTypesParam.split(',') : undefined,
      sourceVessel: sourceVessel || undefined,
    });

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      events,
      count: events.length,
      source: 'sqlite'
    }));
  }

  // Add HTTP callback subscription
  if (url === '/api/telemetry/callback' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        if (!parsed.vesselId || !parsed.callbackUrl) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'vesselId and callbackUrl are required' }));
        }
        const sub = guild.addHttpCallbackSubscription({
          vesselId: parsed.vesselId,
          callbackUrl: parsed.callbackUrl,
          pillars: parsed.pillars,
          eventTypes: parsed.eventTypes,
        });
        res.writeHead(201, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          subscription: sub,
          totalSubscriptions: guild.getHttpCallbackSubscriptions().length
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // Get HTTP callback subscriptions
  if (url === '/api/telemetry/callback' && req.method === 'GET') {
    const subs = guild.getHttpCallbackSubscriptions();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      subscriptions: subs,
      count: subs.length
    }));
  }

  // Remove HTTP callback subscription
  if (url.startsWith('/api/telemetry/callback') && req.method === 'DELETE') {
    const fullUrl = req.url || '/';
    const searchParams = new URL(fullUrl, `http://localhost:${PORT}`).searchParams;
    const id = searchParams.get('id');

    if (!id) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'id query parameter is required' }));
    }

    const removed = guild.removeHttpCallbackSubscription(id);
    if (!removed) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Subscription not found' }));
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      removed: id
    }));
  }

  // ============================================================================
  // Phase 5: Security ↔ Agents Cross-Pillar Endpoints (Section 4.2)
  // ============================================================================

  // Report a system anomaly (Perception → Agents)
  if (url === '/api/anomaly/report' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        if (!parsed.source || !parsed.severity || !parsed.description) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'source, severity, and description are required' }));
        }
        const anomaly = guild.reportAnomaly({
          source: parsed.source,
          severity: parsed.severity,
          description: parsed.description,
          metrics: parsed.metrics || {},
        });
        res.writeHead(201, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          anomaly,
          totalAnomalies: guild.getAnomalies().length
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // Get system anomalies for quest generation
  if (url === '/api/anomaly/list' && req.method === 'GET') {
    const fullUrl = req.url || '/';
    const searchParams = new URL(fullUrl, `http://localhost:${PORT}`).searchParams;
    const unacknowledged = searchParams.get('unacknowledged') === 'true';

    const anomalies = guild.getAnomalies(unacknowledged);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      anomalies,
      count: anomalies.length,
      filter: unacknowledged ? 'unacknowledged' : 'all'
    }));
  }

  // Acknowledge a system anomaly
  if (url === '/api/anomaly/acknowledge' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        if (!parsed.id) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'id is required' }));
        }
        const acknowledged = guild.acknowledgeAnomaly(parsed.id);
        if (!acknowledged) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Anomaly not found' }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          acknowledged: parsed.id
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // Record quest progress telemetry (Agents → Perception)
  if (url === '/api/telemetry/quest' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        if (!parsed.questId || !parsed.vesselId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'questId and vesselId are required' }));
        }
        const entry = guild.recordQuestTelemetry({
          questId: parsed.questId,
          stage: Number(parsed.stage) || 1,
          progress: Number(parsed.progress) || 0,
          vesselId: parsed.vesselId,
          pilot: parsed.pilot || 'AETH-PRIME',
        });
        res.writeHead(201, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          entry,
          totalEntries: guild.getQuestTelemetry(parsed.questId).length
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // Get quest telemetry
  if (url === '/api/telemetry/quest' && req.method === 'GET') {
    const fullUrl = req.url || '/';
    const searchParams = new URL(fullUrl, `http://localhost:${PORT}`).searchParams;
    const questId = searchParams.get('questId');

    const entries = guild.getQuestTelemetry(questId || undefined);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      entries,
      count: entries.length,
      questId: questId || 'all'
    }));
  }

  // ============================================================================
  // Phase 6: Event Replay & Inventory Consumption
  // ============================================================================

  // Consume an inventory item — completes Cross-Game Inventory pattern (Section 7.3)
  if (url === '/api/economy/consume' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        if (!parsed.itemId || !parsed.consumingVessel) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'itemId and consumingVessel are required' }));
        }
        const result = guild.consumeInventoryItem(
          parsed.itemId,
          Number(parsed.quantity) || 1,
          parsed.consumingVessel,
          parsed.pilot
        );
        if (!result.success) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(result));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          ...result,
          inventory: guild.getInventory()
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // Transfer an inventory item between vessels
  if (url === '/api/economy/transfer' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        if (!parsed.itemId || !parsed.fromVessel || !parsed.toVessel) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'itemId, fromVessel, and toVessel are required' }));
        }
        const result = guild.transferItem(
          parsed.itemId,
          Number(parsed.quantity) || 1,
          parsed.fromVessel,
          parsed.toVessel,
          parsed.pilot
        );
        if (!result.success) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(result));
        }
        res.writeHead(201, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          ...result,
          inventory: guild.getInventory()
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // Replay persisted events for offline vessel catch-up
  if (url.startsWith('/api/telemetry/replay') && req.method === 'GET') {
    const fullUrl = req.url || '/';
    const searchParams = new URL(fullUrl, `http://localhost:${PORT}`).searchParams;
    const since = searchParams.get('since');
    const limit = searchParams.get('limit');
    const pillarsParam = searchParams.get('pillars');
    const eventTypesParam = searchParams.get('eventTypes');
    const sourceVessel = searchParams.get('sourceVessel');

    const events = guild.replayEventsSince(since || undefined, {
      limit: limit ? Number(limit) : 200,
      pillars: pillarsParam ? pillarsParam.split(',') : undefined,
      eventTypes: eventTypesParam ? eventTypesParam.split(',') : undefined,
      sourceVessel: sourceVessel || undefined,
    });

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      events,
      count: events.length,
      since: since || 'all',
      source: 'sqlite'
    }));
  }

  // Batch record multiple telemetry events
  if (url === '/api/telemetry/batch' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '[]');
        if (!Array.isArray(parsed) || parsed.length === 0) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'events array is required and must not be empty' }));
        }
        if (parsed.length > 50) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'Maximum 50 events per batch' }));
        }
        const results = guild.batchRecordTelemetry(parsed);
        res.writeHead(201, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          events: results,
          count: results.length
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // Query Service Registry for vessel discovery
  if (url.startsWith('/api/registry') && req.method === 'GET') {
    const fullUrl = req.url || '/';
    const searchParams = new URL(fullUrl, `http://localhost:${PORT}`).searchParams;
    const pillar = searchParams.get('pillar');

    (async () => {
      const result = await guild.queryServiceRegistry(pillar || undefined);
      res.writeHead(result.success ? 200 : 502, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        success: result.success,
        vessels: result.vessels,
        count: result.count,
        error: result.error,
        source: 'service-registry',
        registryPort: Number(process.env.REGISTRY_PORT) || 3030
      }));
    })();
    return;
  }

  // Get Service Registry health
  if (url === '/api/registry/health' && req.method === 'GET') {
    (async () => {
      const result = await guild.getRegistryHealth();
      res.writeHead(result.success ? 200 : 502, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        success: result.success,
        health: result.health,
        error: result.error,
        source: 'service-registry'
      }));
    })();
    return;
  }

  // Get event replay statistics
  if (url === '/api/telemetry/replay/stats' && req.method === 'GET') {
    const stats = guild.getReplayStats();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      stats,
      source: 'sqlite'
    }));
  }

  // ============================================================================
  // Phase 7: Automated Health Monitoring & Failover (Section 9.2)
  // ============================================================================

  // Fleet-wide health snapshot
  if (url === '/api/health/fleet' && req.method === 'GET') {
    const snapshot = guild.getFleetHealthSnapshot();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      snapshot,
      source: 'health-monitor'
    }));
  }

  // Individual vessel health status
  if (url.startsWith('/api/health/vessel') && req.method === 'GET') {
    const fullUrl = req.url || '/';
    const searchParams = new URL(fullUrl, `http://localhost:${PORT}`).searchParams;
    const vesselId = searchParams.get('id');

    if (!vesselId) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'id query parameter is required' }));
    }

    const health = guild.getVesselHealth(vesselId);
    if (!health) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: `Vessel ${vesselId} not found` }));
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      health,
      source: 'health-monitor'
    }));
  }

  // All vessel health statuses
  if (url === '/api/health/all' && req.method === 'GET') {
    const allHealth = guild.getAllVesselHealth();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      vessels: allHealth,
      count: allHealth.length,
      source: 'health-monitor'
    }));
  }

  // Active vessels (accepting events)
  if (url === '/api/health/active' && req.method === 'GET') {
    const active = guild.getActiveVessels();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      vessels: active,
      count: active.length,
      source: 'health-monitor'
    }));
  }

  // Override vessel status (admin)
  if (url === '/api/health/override' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        if (!parsed.vesselId || !parsed.status) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'vesselId and status are required' }));
        }
        const validStatuses = ['ONLINE', 'STANDBY', 'OFFLINE'];
        if (!validStatuses.includes(parsed.status)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: `status must be one of: ${validStatuses.join(', ')}` }));
        }
        const success = guild.overrideVesselStatus(parsed.vesselId, parsed.status);
        if (!success) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: `Vessel ${parsed.vesselId} not found` }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          vesselId: parsed.vesselId,
          newStatus: parsed.status,
          source: 'health-monitor'
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // Health monitor configuration
  if (url === '/api/health/config' && req.method === 'GET') {
    const config = guild.getHealthMonitorConfig();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      config,
      source: 'health-monitor'
    }));
  }

  // Update health monitor configuration
  if (url === '/api/health/config' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        guild.updateHealthMonitorConfig(parsed);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          config: guild.getHealthMonitorConfig(),
          source: 'health-monitor'
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // Health status change log
  if (url.startsWith('/api/health/log') && req.method === 'GET') {
    const fullUrl = req.url || '/';
    const searchParams = new URL(fullUrl, `http://localhost:${PORT}`).searchParams;
    const limit = searchParams.get('limit');
    const log = guild.getHealthStatusChangeLog(limit ? Number(limit) : undefined);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      events: log,
      count: log.length,
      source: 'health-monitor'
    }));
  }

  // ============================================================================
  // Phase 8: Security & Observability Hardening
  // ============================================================================

  // Unified metrics snapshot — aggregates all subsystems
  if (url === '/api/metrics' && req.method === 'GET') {
    const snapshot = guild.getMetricsSnapshot();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      metrics: snapshot,
      source: 'unified-metrics'
    }));
  }

  // Rate limit configuration
  if (url === '/api/rate-limit/config' && req.method === 'GET') {
    const config = guild.getRateLimitConfig();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      config,
      source: 'rate-limiter'
    }));
  }

  // Update rate limit configuration
  if (url === '/api/rate-limit/config' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        guild.updateRateLimitConfig(parsed);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          config: guild.getRateLimitConfig(),
          source: 'rate-limiter'
        }));
      } catch (e: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: e?.message || 'Invalid JSON' }));
      }
    });
    return;
  }

  // Rate limit status for a source
  if (url.startsWith('/api/rate-limit/status') && req.method === 'GET') {
    const fullUrl = req.url || '/';
    const searchParams = new URL(fullUrl, `http://localhost:${PORT}`).searchParams;
    const source = searchParams.get('source');

    if (!source) {
      // Return all statuses if no source specified
      const allStatuses = guild.getAllRateLimitStatuses();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        success: true,
        statuses: allStatuses,
        count: allStatuses.length,
        violations: guild.getRateLimitViolations(),
        source: 'rate-limiter'
      }));
    }

    const status = guild.getRateLimitStatus(source);
    if (!status) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: `No rate limit data for source ${source}` }));
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      success: true,
      status,
      violations: guild.getRateLimitViolations(),
      source: 'rate-limiter'
    }));
  }

  // Apply rate limiting check for POST endpoints
  const clientIp = (req.socket.remoteAddress || '127.0.0.1').replace(/^::ffff:/, '');
  if (req.method === 'POST' && !guild.isRateLimitAllowed(clientIp, url)) {
    res.writeHead(429, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      error: 'Rate limit exceeded',
      retryAfter: Math.ceil(guild.getRateLimitConfig().windowMs / 1000),
      source: 'rate-limiter'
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

// Initialize WebSocket server for real-time telemetry streaming
guild.getTelemetryBus().initWebSocketServer(server, PORT);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`=== Aetherium Multi-Game Guild Hub online at http://localhost:${PORT} ===`);
  console.log(`=== Telemetry WebSocket available at ws://localhost:${PORT}/ws/telemetry ===`);
});

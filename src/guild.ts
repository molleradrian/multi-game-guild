import {
  CrossGameInventoryItem,
  InventoryCategory,
  TelemetryEventType,
  VesselStatus,
  WorldbuildingPillar,
  WorldbuildingTelemetryEvent,
  HealthStatusChangeEvent,
  MetricsSnapshot,
  RateLimitConfig,
  RateLimitStatus,
} from 'aetherium-shared-types';
import { TelemetryBus, SubscriptionFilter, HttpCallbackSubscription } from './telemetry-bus.js';
import { TelemetryPersistence } from './persistence.js';
import { HealthMonitor } from './health-monitor.js';
import { RateLimiter } from './rate-limiter.js';

export interface GuildMember {
  id: string;
  username: string;
  callsign: string;
  rank: string;
  xp: number;
  roles: string[];
  joinedAt: string;
  gameProfiles: Record<string, string>; // gameId -> in-game callsign/rank
}

// Vessel-specific game registry extends the shared VesselRegistryEntry with genre and description
export interface GuildGame {
  id: string;
  name: string;
  subtitle: string;
  genre: string;
  port: number;
  endpoint: string;
  healthPath: string;
  color: string;
  icon: string;
  activePlayers: number;
  status?: VesselStatus;
  description: string;
}

// Vessel-specific telemetry event extends the shared WorldbuildingTelemetryEvent
// with guild-specific fields while maintaining compatibility
export interface CrossGameTelemetryEvent extends Omit<WorldbuildingTelemetryEvent, 'sourceVessel' | 'sourcePort' | 'telemetryData' | 'magnitude' | 'pillar'> {
  gameId: string;
  pillar: WorldbuildingPillar;
}

// Maps game IDs to their primary Worldbuilding Pillar for event routing
const gamePillarMap: Record<string, WorldbuildingPillar> = {
  'mazelet': 'CROSS_PLATFORM_3D',
  'sky-metropolis': 'CROSS_PLATFORM_3D',
  'argon-simulator': 'CROSS_PLATFORM_3D',
  'observx': 'AUTONOMOUS_AGENTS',
  'rezona': 'CROSS_PLATFORM_3D',
  'infin8': 'AUTONOMOUS_AGENTS',
  'reality-engine': 'CROSS_PLATFORM_3D',
  'phaser-arcade': 'CROSS_PLATFORM_3D',
  'iridescents': 'VISUAL_EFFECTS',
  'familiar-feels': 'MEMORY_KNOWLEDGE',
  'aether-grow': 'MEMORY_KNOWLEDGE',
  'seedlands': 'CROSS_PLATFORM_3D',
};

export class GuildManager {
  private members: Map<string, GuildMember> = new Map();
  private games: Map<string, GuildGame> = new Map();
  private telemetryFeed: CrossGameTelemetryEvent[] = [];
  private inventory: Map<string, CrossGameInventoryItem> = new Map();
  private bus: TelemetryBus;
  private persistence: TelemetryPersistence;
  private healthMonitor: HealthMonitor;
  private rateLimiter: RateLimiter;

  constructor() {
    this.bus = new TelemetryBus();
    this.persistence = new TelemetryPersistence();
    this.persistence.init();
    this.healthMonitor = new HealthMonitor();
    this.rateLimiter = new RateLimiter({
      maxRequests: 60,
      windowMs: 60000,
      enabled: true,
      endpoints: [],
    });

    // Wire persistence callback to telemetry bus
    this.bus.setPersistenceCallback((event) => {
      this.persistence.insertEvent({
        id: event.id,
        timestamp: event.timestamp,
        sourceVessel: event.sourceVessel,
        sourcePort: event.sourcePort,
        eventType: event.eventType,
        summary: event.summary,
        telemetryData: event.telemetryData,
        magnitude: event.magnitude,
        gameId: event.gameId,
        pilot: event.pilot,
        xpAwarded: event.xpAwarded,
        pillar: event.pillar,
      });
    });

    // Wire callback subscription storage
    this.bus.setCallbackStoreCallback((sub) => {
      this.persistence.insertSubscription({
        id: sub.id,
        vesselId: sub.vesselId,
        callbackUrl: sub.callbackUrl,
        subscribedPillars: sub.filter.pillars?.map((p: WorldbuildingPillar) => p) || [],
        subscribedEventTypes: sub.filter.eventTypes?.map((e: TelemetryEventType) => e) || [],
      });
    });

    // Wire health status change events to telemetry
    this.healthMonitor.onStatusChange((event: HealthStatusChangeEvent) => {
      this.recordTelemetry({
        gameId: event.vesselId,
        pilot: 'SYSTEM',
        eventType: 'WORLD_EVENT',
        summary: `Health status change: ${event.vesselId} ${event.previousStatus} → ${event.newStatus} (${event.reason})`,
        xpAwarded: 0,
      });
    });

    // Wire health check into telemetry bus — skip forwarding to STANDBY vessels (Section 9.2)
    this.bus.setHealthCheckFn((vesselId: string) => this.healthMonitor.isForwardingSuspended(vesselId));

    const defaultGames: GuildGame[] = [
      {
        id: 'mazelet',
        name: 'Mazelet // Open World Citadel',
        subtitle: '3D Spatial Labyrinth & 9-Model AI Colosseum',
        genre: '3D Spatial Navigation & AI Arena',
        port: 3014,
        endpoint: 'http://localhost:3014',
        healthPath: '/',
        color: '#06b6d4',
        icon: '🧭',
        activePlayers: 9,
        description: 'First-person 3D labyrinth nestled in a 360x360m procedural open world with 9 AI model personas racing in parallel.'
      },
      {
        id: 'sky-metropolis',
        name: 'Sky Metropolis',
        subtitle: 'Sovereign City & Aetherium Refinery Sim',
        genre: '3D Urban Strategy & Telemetry Hub',
        port: 3015,
        endpoint: 'http://localhost:3015',
        healthPath: '/api/health',
        color: '#38bdf8',
        icon: '🏙️',
        activePlayers: 4,
        description: '3D sovereign sky-city builder with Gemini AI Mayoral Advisor (Aetheria) and Re-Ality physics telemetry ingestion.'
      },
      {
        id: 'argon-simulator',
        name: 'ARGON // 3D Compound Simulator',
        subtitle: 'Argon-18 Atomic Harvester & Noble-Gas Synthesis',
        genre: '3D Molecular Synthesis Arena',
        port: 3014,
        endpoint: 'http://localhost:3014/argon',
        healthPath: '/argon',
        color: '#a855f7',
        icon: '⚛️',
        activePlayers: 3,
        description: 'Third-person neon cyber-arena where you pilot an Argon-18 Atomic Harvester and fuse exotic noble-gas compounds.'
      },
      {
        id: 'observx',
        name: 'ObservX // Shader Pilot',
        subtitle: 'Retro-SciFi GLSL Fractal Ship + Project Genie 3',
        genre: '3D Fractal Exploration & World Model',
        port: 3017,
        endpoint: 'http://localhost:3017',
        healthPath: '/api/health',
        color: '#f59e0b',
        icon: '🚀',
        activePlayers: 2,
        description: 'Travel through procedurally generated 3D GLSL fractal worlds backed by the Project Genie 3 latent world model.'
      },
      {
        id: 'rezona',
        name: 'Rezona: Steel Boulevard',
        subtitle: '3D WebGL Armored Tank Combat Showcase',
        genre: '3D Vehicular Tactical Action',
        port: 3018,
        endpoint: 'http://localhost:3018',
        healthPath: '/api/health',
        color: '#ef4444',
        icon: '🛡️',
        activePlayers: 2,
        description: 'High-octane 3D WebGL tank combat showcase with turret mouse aim, main cannon ballistics, and dynamic audio streaming.'
      },
      {
        id: 'infin8',
        name: 'Infin8 // Infinite Adventure Engine',
        subtitle: 'Generative AI RPG & Lore Engine',
        genre: 'AI Choose-Your-Own-Adventure RPG',
        port: 3019,
        endpoint: 'http://localhost:3019',
        healthPath: '/',
        color: '#10b981',
        icon: '♾️',
        activePlayers: 1,
        description: 'Infinite branching RPG with real-time Gemini visual generation, companion loyalty mechanics, and tactical combat history.'
      },
      {
        id: 'reality-engine',
        name: 'Aetherium Re-Ality Engine (RugbyMeta)',
        subtitle: 'v0.5 Prolate Ellipsoid Physics & 1-3-3-1 Pod Deck',
        genre: '3D Sports Physics & Telemetry Sim',
        port: 3020,
        endpoint: 'http://localhost:3020',
        healthPath: '/api/health',
        color: '#ec4899',
        icon: '🏉',
        activePlayers: 15,
        description: 'Prolate ellipsoid physics engine with 6-skin tether system, D3 force-directed 1-3-3-1 pod sync deck, and 200Hz BLE pedal HUD.'
      },
      {
        id: 'phaser-arcade',
        name: 'Aetherium Nexus // Cyber Pulse Defender',
        subtitle: 'Phaser 3.87 Cyber Shmup & 40Hz Stomp Bomb',
        genre: '2D Fast-Paced Retro Shmup',
        port: 3021,
        endpoint: 'http://localhost:3021',
        healthPath: '/api/health',
        color: '#22d3ee',
        icon: '🚀',
        activePlayers: 4,
        description: 'Pilot the cyber-interceptor, battle waves of glitch drones, collect phonon crystals, and detonate 120N kinetic stomp bombs cascading into Arcade City.'
      },
      {
        id: 'iridescents',
        name: 'The Iridescents // Tech-Noir Codex',
        subtitle: '3D / AR Five-Vessel Prismatic Visualizer',
        genre: 'Interactive 3D/AR Graphic Novel & Vessel Sim',
        port: 3022,
        endpoint: 'http://localhost:3022',
        healthPath: '/',
        color: '#14b8a6',
        icon: '💎',
        activePlayers: 5,
        description: 'Prismatic tech-noir codex mapping the five sovereign vessels into interactive 3D and AR camera overlays.'
      },
      {
        id: 'familiar-feels',
        name: 'Familiar Feels // Animus Lattice',
        subtitle: 'Lattice v4.7 Topology & Optic Nerve Scanner',
        genre: 'Active Network Topology & Signal Diagnostics',
        port: 3026,
        endpoint: 'http://localhost:3026',
        healthPath: '/api/health',
        color: '#8b5cf6',
        icon: '📡',
        activePlayers: 3,
        description: 'Real-time diagnostic topology, signal chain monitoring, Optic Nerve radar scanline decoder, and bidirectional transceiver for Aetherium operators.'
      },
      {
        id: 'aether-grow',
        name: 'AetherGrow // DataSnoop Engine',
        subtitle: 'Enterprise Telemetry & Statistical Stream',
        genre: 'Telemetry Analytics & Anomaly Detection',
        port: 3028,
        endpoint: 'http://localhost:3028',
        healthPath: '/api/health',
        color: '#10b981',
        icon: '📈',
        activePlayers: 4,
        description: 'Multi-stream statistical telemetry engine, diurnal sinusoidal oscillation modeling, real-time APM anomaly detection, and Firestore cloud synchronization.'
      },
      {
        id: 'seedlands',
        name: 'Seedlands // Claude Fable HD',
        subtitle: "Monica's Claude Fable Procedural Exploration Sim",
        genre: 'Procedural Open-World Tactical Exploration',
        port: 3029,
        endpoint: 'http://localhost:3029',
        healthPath: '/api/health',
        color: '#f59e0b',
        icon: '🗺️',
        activePlayers: 6,
        description: 'Text-seed driven procedural terrain synthesizer, Ancient Anomaly cartography, monster den warfare, outpost settlements, and autonomous simulation AI.'
      }
    ];

    for (const g of defaultGames) {
      this.registerGame(g);
    }

    // Register all vessels with the health monitor
    for (const g of defaultGames) {
      const pillar = gamePillarMap[g.id] || 'MEMORY_KNOWLEDGE';
      this.healthMonitor.registerVessel({
        vesselId: g.id,
        port: g.port,
        healthPath: g.healthPath,
        primaryPillar: pillar,
      });
    }
    this.healthMonitor.start();

    this.addMember({
      id: 'commander-01',
      username: 'Adrian Moller',
      callsign: 'AETH-PRIME',
      rank: 'Sovereign Architect',
      xp: 15450,
      roles: ['Guild Master', 'Fleet Architect', 'Navigator'],
      joinedAt: new Date().toISOString(),
      gameProfiles: {
        'mazelet': 'Seeker-Prime (LVL 12)',
        'sky-metropolis': 'High Mayor Aether',
        'argon-simulator': 'Harvester-18',
        'observx': 'Shader-Pilot-01',
        'rezona': 'Commander Steel',
        'infin8': 'Loreweaver',
        'reality-engine': 'Pod-Captain-10',
        'phaser-arcade': 'Nexus-Ace',
        'iridescents': 'Vessel-Prime',
        'familiar-feels': 'Lattice-Overseer',
        'aether-grow': 'DataSnoop-Overseer',
        'seedlands': 'Fable-Cartographer'
      }
    });

    this.recordTelemetry({
      gameId: 'sky-metropolis',
      pilot: 'AETH-PRIME',
      eventType: 'CITADEL_LINK',
      summary: 'Linked Sky Metropolis (3015) with Mazelet Open World (3014) and Argon Simulator (3016).',
      xpAwarded: 500
    });

    // Default Starting Inventory
    this.addInventoryItem({
      id: 'inv-biomass-01',
      name: 'Seedlands Ancient Spore Clust',
      category: 'botany',
      quantity: 5,
      quality: 'High Purity',
      sourceGame: 'seedlands',
      timestamp: new Date().toISOString()
    });
  }

  public getInventory(): CrossGameInventoryItem[] {
    return Array.from(this.inventory.values());
  }

  public addInventoryItem(item: CrossGameInventoryItem): CrossGameInventoryItem {
    const existing = this.inventory.get(item.id);
    if (existing) {
      existing.quantity += item.quantity;
      return existing;
    }
    this.inventory.set(item.id, item);
    return item;
  }

  public consumeItem(itemId: string, quantity: number): boolean {
    const existing = this.inventory.get(itemId);
    if (!existing || existing.quantity < quantity) return false;
    existing.quantity -= quantity;
    if (existing.quantity <= 0) {
      this.inventory.delete(itemId);
    }
    return true;
  }

  public registerGame(game: GuildGame): void {
    this.games.set(game.id, game);
  }

  public getGames(): GuildGame[] {
    return Array.from(this.games.values());
  }

  public addMember(member: GuildMember): void {
    this.members.set(member.id, member);
  }

  public getMembers(): GuildMember[] {
    return Array.from(this.members.values());
  }

  public recordTelemetry(evt: Omit<CrossGameTelemetryEvent, 'id' | 'timestamp' | 'pillar'>): CrossGameTelemetryEvent {
    // Route to pillar based on gameId
    const pillar = gamePillarMap[evt.gameId] || 'MEMORY_KNOWLEDGE';
    const entry: CrossGameTelemetryEvent = {
      id: `guild-evt-${Date.now().toString().slice(-6)}`,
      timestamp: new Date().toISOString(),
      pillar,
      ...evt
    };
    this.telemetryFeed.unshift(entry);
    if (this.telemetryFeed.length > 50) this.telemetryFeed.pop();

    const m = this.members.get('commander-01');
    if (m && evt.xpAwarded) {
      m.xp += evt.xpAwarded;
    }

    // Dispatch through telemetry bus with pillar-based routing
    this.bus.routeToPillar(pillar, entry);

    return entry;
  }

  public getTelemetryFeed(): CrossGameTelemetryEvent[] {
    return this.telemetryFeed;
  }

  /**
   * Get the telemetry bus instance for WebSocket initialization and subscription management.
   */
  public getTelemetryBus(): TelemetryBus {
    return this.bus;
  }

  /**
   * Resolve the pillar for a game ID.
   */
  public resolvePillar(gameId: string): WorldbuildingPillar {
    return gamePillarMap[gameId] || 'MEMORY_KNOWLEDGE';
  }

  // ============================================================================
  // Cross-Pillar Endpoints — Phase 4
  // ============================================================================

  /**
   * Codex asset catalog — stores shader, audio, and biological assets.
   * Contract: VFX → Memory (Section 4.5)
   */
  private codexAssets: Array<{
    id: string;
    assetType: string;
    shaderCode?: string;
    metadata: Record<string, unknown>;
    sourceVessel: string;
    timestamp: string;
  }> = [];

  /**
   * Canon lore entries — provides context for quest generation.
   * Contract: Memory → Agents (Section 4.4)
   */
  private canonLore: Array<{
    id: string;
    title: string;
    text: string;
    category: string;
    timestamp: string;
  }> = [
    {
      id: 'lore-001',
      title: 'Sovereign Navigation Axiom',
      text: 'To chart the boundless coordinates of the Aether is to recognize that spatial navigation is merely the external projection of an untethered sovereign consciousness.',
      category: 'navigation',
      timestamp: new Date().toISOString()
    },
    {
      id: 'lore-002',
      title: 'The Labyrinth Instrument',
      text: 'The labyrinth is not a prison; it is an instrument of emergent thought, carving order from the infinite void.',
      category: 'emergence',
      timestamp: new Date().toISOString()
    },
    {
      id: 'lore-003',
      title: 'Coalescence Protocol',
      text: 'No node is truly solitary; through the Coalescence Protocol, knowledge gained in isolated corridors propagates across the entire constellation.',
      category: 'constellation',
      timestamp: new Date().toISOString()
    },
    {
      id: 'lore-004',
      title: 'Acoustic Resonance',
      text: 'Acoustic resonance guides the wayfarer where optical geometry falters. Listen to the sub-bass frequencies.',
      category: 'navigation',
      timestamp: new Date().toISOString()
    },
    {
      id: 'lore-005',
      title: 'Living Constitution Article VIII',
      text: 'Under Living Constitution Article VIII, all explored paths are sovereign and every step in the maze leaves an indelible imprint upon the lattice.',
      category: 'constitution',
      timestamp: new Date().toISOString()
    }
  ];

  /**
   * Biological patterns — procedural growth algorithms for AetherGrow.
   * Contract: Memory → VFX (Section 4.5)
   */
  private biologicalPatterns: Array<{
    id: string;
    name: string;
    algorithm: string;
    parameters: Record<string, unknown>;
    timestamp: string;
  }> = [
    {
      id: 'bio-001',
      name: 'Fractal Branching',
      algorithm: 'recursive_l_system',
      parameters: { depth: 6, angle: 25.5, lengthRatio: 0.68 },
      timestamp: new Date().toISOString()
    },
    {
      id: 'bio-002',
      name: 'Voronoi Cellular Growth',
      algorithm: 'voronoi_tessellation',
      parameters: { seedCount: 12, expansionRate: 0.3, cellMutation: 0.15 },
      timestamp: new Date().toISOString()
    },
    {
      id: 'bio-003',
      name: 'Diurnal Sinusoidal Oscillation',
      algorithm: 'sinusoidal_cycle',
      parameters: { period: 24, amplitude: 0.4, phaseShift: 3.14 },
      timestamp: new Date().toISOString()
    }
  ];

  /**
   * Catalog a shader, audio, or biological asset in the codex.
   * Contract: VFX → Memory (Section 4.5)
   */
  public catalogAsset(asset: {
    assetType: string;
    shaderCode?: string;
    metadata: Record<string, unknown>;
    sourceVessel: string;
  }): {
    id: string;
    assetType: string;
    shaderCode?: string;
    metadata: Record<string, unknown>;
    sourceVessel: string;
    timestamp: string;
  } {
    const entry = {
      id: `asset-${Date.now().toString().slice(-6)}`,
      ...asset,
      timestamp: new Date().toISOString()
    };
    this.codexAssets.unshift(entry);
    if (this.codexAssets.length > 100) this.codexAssets.pop();
    return entry;
  }

  /**
   * Get all cataloged assets.
   */
  public getAssets(): Array<{
    id: string;
    assetType: string;
    shaderCode?: string;
    metadata: Record<string, unknown>;
    sourceVessel: string;
    timestamp: string;
  }> {
    return this.codexAssets;
  }

  /**
   * Get canon lore entries for quest generation.
   * Contract: Memory → Agents (Section 4.4)
   */
  public getCanonLore(category?: string): Array<{
    id: string;
    title: string;
    text: string;
    category: string;
    timestamp: string;
  }> {
    if (category) {
      return this.canonLore.filter(l => l.category === category);
    }
    return this.canonLore;
  }

  /**
   * Add a canon lore entry.
   */
  public addCanonLore(entry: {
    title: string;
    text: string;
    category: string;
  }): {
    id: string;
    title: string;
    text: string;
    category: string;
    timestamp: string;
  } {
    const lore = {
      id: `lore-${Date.now().toString().slice(-6)}`,
      ...entry,
      timestamp: new Date().toISOString()
    };
    this.canonLore.unshift(lore);
    if (this.canonLore.length > 50) this.canonLore.pop();
    return lore;
  }

  /**
   * Get biological patterns for procedural growth.
   * Contract: Memory → VFX (Section 4.5)
   */
  public getBiologicalPatterns(): Array<{
    id: string;
    name: string;
    algorithm: string;
    parameters: Record<string, unknown>;
    timestamp: string;
  }> {
    return this.biologicalPatterns;
  }

  /**
   * Build world state snapshot for 3D vessels.
   * Contract: Memory → 3D (Section 4.1)
   */
  public buildWorldState(): {
    timestamp: string;
    inventory: CrossGameInventoryItem[];
    telemetry: CrossGameTelemetryEvent[];
    members: GuildMember[];
    games: GuildGame[];
    codexAssets: number;
    canonLore: number;
  } {
    return {
      timestamp: new Date().toISOString(),
      inventory: this.getInventory(),
      telemetry: this.getTelemetryFeed().slice(0, 10),
      members: this.getMembers(),
      games: this.getGames(),
      codexAssets: this.codexAssets.length,
      canonLore: this.canonLore.length
    };
  }

  // ============================================================================
  // Phase 5: Persistence & Subscription Callbacks
  // ============================================================================

  /**
   * Get telemetry persistence statistics.
   */
  public getTelemetryStats(): {
    totalEvents: number;
    eventsByPillar: Record<string, number>;
    eventsByType: Record<string, number>;
  } {
    return this.persistence.getStats();
  }

  /**
   * Query persisted telemetry events from SQLite.
   */
  public queryPersistedEvents(options?: {
    limit?: number;
    pillars?: string[];
    eventTypes?: string[];
    sourceVessel?: string;
  }) {
    return this.persistence.queryEvents(options);
  }

  /**
   * Add an HTTP callback subscription for real-time event delivery.
   */
  public addHttpCallbackSubscription(sub: {
    vesselId: string;
    callbackUrl: string;
    pillars?: WorldbuildingPillar[];
    eventTypes?: TelemetryEventType[];
  }): HttpCallbackSubscription {
    const id = `http-cb-${Date.now().toString().slice(-6)}`;
    const subscription: HttpCallbackSubscription = {
      id,
      vesselId: sub.vesselId,
      callbackUrl: sub.callbackUrl,
      filter: {
        pillars: sub.pillars,
        eventTypes: sub.eventTypes,
      },
    };
    this.bus.addHttpCallbackSubscription(subscription);
    return subscription;
  }

  /**
   * Remove an HTTP callback subscription.
   */
  public removeHttpCallbackSubscription(id: string): boolean {
    return this.bus.removeHttpCallbackSubscription(id);
  }

  /**
   * Get all HTTP callback subscriptions.
   */
  public getHttpCallbackSubscriptions(): HttpCallbackSubscription[] {
    return this.bus.getHttpCallbackSubscriptions();
  }

  // ============================================================================
  // Phase 5: Security ↔ Agents Cross-Pillar Endpoints (Section 4.2)
  // ============================================================================

  /**
   * System anomaly log — detected by Security & Perception pillar.
   * Contract: Security → Agents (Section 4.2)
   */
  private systemAnomalies: Array<{
    id: string;
    timestamp: string;
    source: string;
    severity: 'low' | 'medium' | 'high' | 'critical';
    description: string;
    metrics: Record<string, unknown>;
    acknowledged: boolean;
  }> = [];

  /**
   * Report a system anomaly detected by emergence-app or Arcade-City-Sidecar.
   * Contract: Perception → Agents (Section 4.2)
   */
  public reportAnomaly(anomaly: {
    source: string;
    severity: 'low' | 'medium' | 'high' | 'critical';
    description: string;
    metrics: Record<string, unknown>;
  }): {
    id: string;
    timestamp: string;
    source: string;
    severity: 'low' | 'medium' | 'high' | 'critical';
    description: string;
    metrics: Record<string, unknown>;
    acknowledged: boolean;
  } {
    const entry = {
      id: `anomaly-${Date.now().toString().slice(-6)}`,
      timestamp: new Date().toISOString(),
      ...anomaly,
      acknowledged: false,
    };
    this.systemAnomalies.unshift(entry);
    if (this.systemAnomalies.length > 100) this.systemAnomalies.pop();

    // Record as telemetry event
    this.recordTelemetry({
      gameId: 'emergence-app',
      pilot: 'SYSTEM',
      eventType: 'WORLD_EVENT',
      summary: `Anomaly detected: ${anomaly.description}`,
      xpAwarded: 0,
    });

    return entry;
  }

  /**
   * Get system anomalies for quest generation.
   * Contract: Perception → Agents (Section 4.2)
   */
  public getAnomalies(unacknowledgedOnly?: boolean): Array<{
    id: string;
    timestamp: string;
    source: string;
    severity: 'low' | 'medium' | 'high' | 'critical';
    description: string;
    metrics: Record<string, unknown>;
    acknowledged: boolean;
  }> {
    if (unacknowledgedOnly) {
      return this.systemAnomalies.filter(a => !a.acknowledged);
    }
    return this.systemAnomalies;
  }

  /**
   * Acknowledge a system anomaly.
   */
  public acknowledgeAnomaly(id: string): boolean {
    const anomaly = this.systemAnomalies.find(a => a.id === id);
    if (anomaly) {
      anomaly.acknowledged = true;
      return true;
    }
    return false;
  }

  /**
   * Quest telemetry log — tracks quest progress across vessels.
   * Contract: Agents → Perception (Section 4.2)
   */
  private questTelemetry: Array<{
    id: string;
    timestamp: string;
    questId: string;
    stage: number;
    progress: number;
    vesselId: string;
    pilot: string;
  }> = [];

  /**
   * Record quest progress telemetry.
   * Contract: Agents → Perception (Section 4.2)
   */
  public recordQuestTelemetry(data: {
    questId: string;
    stage: number;
    progress: number;
    vesselId: string;
    pilot: string;
  }): {
    id: string;
    timestamp: string;
    questId: string;
    stage: number;
    progress: number;
    vesselId: string;
    pilot: string;
  } {
    const entry = {
      id: `quest-tel-${Date.now().toString().slice(-6)}`,
      timestamp: new Date().toISOString(),
      ...data,
    };
    this.questTelemetry.unshift(entry);
    if (this.questTelemetry.length > 100) this.questTelemetry.pop();
    return entry;
  }

  /**
   * Get quest telemetry for monitoring.
   */
  public getQuestTelemetry(questId?: string): Array<{
    id: string;
    timestamp: string;
    questId: string;
    stage: number;
    progress: number;
    vesselId: string;
    pilot: string;
  }> {
    if (questId) {
      return this.questTelemetry.filter(q => q.questId === questId);
    }
    return this.questTelemetry;
  }

  // ============================================================================
  // Phase 6: Event Replay & Inventory Consumption
  // ============================================================================

  /**
   * Consume an inventory item — completes the Cross-Game Inventory pattern (Section 7.3).
   * Records the consumption as telemetry and updates item quantity.
   * Contract: Memory → 3D (Section 4.1)
   */
  public consumeInventoryItem(itemId: string, quantity: number, consumingVessel: string, pilot?: string): {
    success: boolean;
    item?: CrossGameInventoryItem;
    remaining?: number;
    error?: string;
  } {
    const item = this.inventory.get(itemId);
    if (!item) {
      return { success: false, error: `Item ${itemId} not found` };
    }
    if (item.quantity < quantity) {
      return { success: false, error: `Insufficient quantity: have ${item.quantity}, requested ${quantity}` };
    }

    item.quantity -= quantity;
    const remaining = item.quantity;

    // Remove item if fully consumed
    if (remaining <= 0) {
      this.inventory.delete(itemId);
    }

    // Record consumption as telemetry
    this.recordTelemetry({
      gameId: consumingVessel,
      pilot: pilot || 'SYSTEM',
      eventType: 'INVENTORY_DEPOSIT',
      summary: `Consumed ${quantity}x ${item.name} in ${consumingVessel}`,
      xpAwarded: 0,
    });

    return { success: true, remaining: Math.max(0, remaining) };
  }

  /**
   * Transfer an inventory item from one vessel's context to another.
   * Records the transfer as telemetry.
   */
  public transferItem(itemId: string, quantity: number, fromVessel: string, toVessel: string, pilot?: string): {
    success: boolean;
    item?: CrossGameInventoryItem;
    error?: string;
  } {
    const item = this.inventory.get(itemId);
    if (!item) {
      return { success: false, error: `Item ${itemId} not found` };
    }
    if (item.quantity < quantity) {
      return { success: false, error: `Insufficient quantity: have ${item.quantity}, requested ${quantity}` };
    }

    item.quantity -= quantity;
    if (item.quantity <= 0) {
      this.inventory.delete(itemId);
    }

    // Create destination item
    const transferred: CrossGameInventoryItem = {
      id: `${item.id}-to-${toVessel}-${Date.now().toString().slice(-6)}`,
      name: item.name,
      category: item.category,
      quantity,
      quality: item.quality,
      sourceGame: fromVessel,
      destinationGame: toVessel,
      timestamp: new Date().toISOString(),
    };
    this.inventory.set(transferred.id, transferred);

    // Record transfer as telemetry
    this.recordTelemetry({
      gameId: fromVessel,
      pilot: pilot || 'SYSTEM',
      eventType: 'INVENTORY_DEPOSIT',
      summary: `Transferred ${quantity}x ${item.name} from ${fromVessel} to ${toVessel}`,
      xpAwarded: 0,
    });

    return { success: true, item: transferred };
  }

  /**
   * Replay persisted events from SQLite for offline vessel catch-up.
   * Returns events that occurred since the provided timestamp.
   */
  public replayEventsSince(since?: string, options?: {
    limit?: number;
    pillars?: string[];
    eventTypes?: string[];
    sourceVessel?: string;
  }) {
    const baseOptions = {
      limit: options?.limit || 200,
      pillars: options?.pillars,
      eventTypes: options?.eventTypes,
      sourceVessel: options?.sourceVessel,
    };

    let events = this.persistence.queryEvents(baseOptions);

    // Filter by timestamp if provided
    if (since) {
      events = events.filter(e => e.timestamp >= since);
    }

    return events;
  }

  /**
   * Batch record multiple telemetry events.
   * More efficient than individual calls for bulk operations.
   */
  public batchRecordTelemetry(events: Array<{
    gameId: string;
    pilot?: string;
    eventType?: TelemetryEventType;
    summary?: string;
    xpAwarded?: number;
  }>): Array<CrossGameTelemetryEvent> {
    const results: CrossGameTelemetryEvent[] = [];
    for (const evt of events) {
      const result = this.recordTelemetry({
        gameId: evt.gameId,
        pilot: evt.pilot || 'SYSTEM',
        eventType: (evt.eventType as TelemetryEventType) || 'GUILD_SYNC',
        summary: evt.summary || 'Batch telemetry event',
        xpAwarded: evt.xpAwarded || 0,
      });
      results.push(result);
    }
    return results;
  }

  /**
   * Query the Service Registry for vessel discovery.
   * Fetches live vessel status from fleet-supervisor registry (port 3030).
   */
  public async queryServiceRegistry(pillar?: string): Promise<{
    success: boolean;
    vessels?: unknown[];
    count?: number;
    error?: string;
  }> {
    const registryPort = Number(process.env.REGISTRY_PORT) || 3030;
    let url = `http://127.0.0.1:${registryPort}/api/registry/vessels`;

    if (pillar) {
      url = `http://127.0.0.1:${registryPort}/api/registry/capability/${pillar}`;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);

      if (!res.ok) {
        return { success: false, error: `Registry returned ${res.status}` };
      }

      const data = await res.json();
      return {
        success: true,
        vessels: data.vessels || [],
        count: data.count || 0,
      };
    } catch (err: unknown) {
      return {
        success: false,
        error: (err as Error).message || 'Failed to reach Service Registry',
      };
    }
  }

  /**
   * Get registry health status.
   */
  public async getRegistryHealth(): Promise<{
    success: boolean;
    health?: unknown;
    error?: string;
  }> {
    const registryPort = Number(process.env.REGISTRY_PORT) || 3030;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(`http://127.0.0.1:${registryPort}/api/registry/health`, { signal: controller.signal });
      clearTimeout(timer);

      if (!res.ok) {
        return { success: false, error: `Registry health check returned ${res.status}` };
      }

      const data = await res.json();
      return { success: true, health: data };
    } catch (err: unknown) {
      return {
        success: false,
        error: (err as Error).message || 'Failed to reach Service Registry',
      };
    }
  }

  /**
   * Get event replay statistics — count of events by time window.
   */
  public getReplayStats(): {
    totalPersisted: number;
    lastHour: number;
    last24Hours: number;
    last7Days: number;
  } {
    const stats = this.persistence.getStats();
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const allEvents = this.persistence.queryEvents({ limit: 10000 });
    const lastHour = allEvents.filter(e => e.timestamp >= oneHourAgo).length;
    const last24Hours = allEvents.filter(e => e.timestamp >= oneDayAgo).length;
    const last7Days = allEvents.filter(e => e.timestamp >= sevenDaysAgo).length;

    return {
      totalPersisted: stats.totalEvents,
      lastHour,
      last24Hours,
      last7Days,
    };
  }

  // ============================================================================
  // Phase 7: Automated Health Monitoring & Failover (Section 9.2)
  // ============================================================================

  /**
   * Get the health monitor instance.
   */
  public getHealthMonitor(): HealthMonitor {
    return this.healthMonitor;
  }

  /**
   * Get fleet-wide health snapshot.
   * Implements Section 9.2: Health Check Fallback.
   */
  public getFleetHealthSnapshot() {
    return this.healthMonitor.getFleetSnapshot();
  }

  /**
   * Get health status for a specific vessel.
   */
  public getVesselHealth(vesselId: string) {
    return this.healthMonitor.getVesselHealth(vesselId);
  }

  /**
   * Get all vessel health statuses.
   */
  public getAllVesselHealth() {
    return this.healthMonitor.getAllHealthStatus();
  }

  /**
   * Check if event forwarding is suspended for a vessel.
   * Used by TelemetryBus to skip STANDBY/OFFLINE vessels.
   */
  public isForwardingSuspended(vesselId: string): boolean {
    return this.healthMonitor.isForwardingSuspended(vesselId);
  }

  /**
   * Get vessels that are currently accepting events.
   */
  public getActiveVessels(): string[] {
    return this.healthMonitor.getActiveVessels();
  }

  /**
   * Manually override a vessel's health status.
   */
  public overrideVesselStatus(vesselId: string, status: 'ONLINE' | 'STANDBY' | 'OFFLINE'): boolean {
    return this.healthMonitor.overrideStatus(vesselId, status);
  }

  /**
   * Get health monitor configuration.
   */
  public getHealthMonitorConfig() {
    return this.healthMonitor.getConfig();
  }

  /**
   * Update health monitor configuration.
   */
  public updateHealthMonitorConfig(config: {
    probeIntervalMs?: number;
    probeTimeoutMs?: number;
    failureThreshold?: number;
    recoveryThreshold?: number;
  }): void {
    this.healthMonitor.updateConfig(config);
  }

  /**
   * Get health status change event log.
   */
  public getHealthStatusChangeLog(limit?: number) {
    return this.healthMonitor.getStatusChangeLog(limit);
  }

  // ============================================================================
  // Phase 8: Security & Observability Hardening
  // ============================================================================

  /**
   * Get the rate limiter instance.
   */
  public getRateLimiter(): RateLimiter {
    return this.rateLimiter;
  }

  /**
   * Check if a request should be rate limited.
   */
  public isRateLimitAllowed(source: string, endpoint: string): boolean {
    return this.rateLimiter.isAllowed(source, endpoint);
  }

  /**
   * Get rate limit configuration.
   */
  public getRateLimitConfig() {
    return this.rateLimiter.getConfig();
  }

  /**
   * Update rate limit configuration at runtime.
   */
  public updateRateLimitConfig(config: Partial<RateLimitConfig>): void {
    this.rateLimiter.updateConfig(config);
  }

  /**
   * Get rate limit status for a source.
   */
  public getRateLimitStatus(source: string) {
    return this.rateLimiter.getStatus(source);
  }

  /**
   * Get all rate limit statuses.
   */
  public getAllRateLimitStatuses(): RateLimitStatus[] {
    return this.rateLimiter.getAllStatuses();
  }

  /**
   * Get rate limit violation count.
   */
  public getRateLimitViolations(): number {
    return this.rateLimiter.getViolationCount();
  }

  /**
   * Build a unified metrics snapshot aggregating all subsystems.
   * Implements Section 10.3 observability foundation.
   */
  public getMetricsSnapshot(): MetricsSnapshot {
    const stats = this.persistence.getStats();
    const replayStats = this.getReplayStats();
    const healthSnapshot = this.healthMonitor.getFleetSnapshot();
    const anomalies = this.getAnomalies(true);
    const questEntries = this.questTelemetry;
    const uniqueQuests = new Set(questEntries.map(q => q.questId));

    return {
      timestamp: new Date().toISOString(),
      totalEvents: stats.totalEvents,
      eventsByPillar: stats.eventsByPillar,
      eventsByType: stats.eventsByType,
      eventsLastHour: replayStats.lastHour,
      eventsLast24Hours: replayStats.last24Hours,
      fleetCoherence: healthSnapshot.coherence,
      onlineVessels: healthSnapshot.onlineCount,
      totalVessels: healthSnapshot.totalVessels,
      inventoryCount: this.getInventory().length,
      activeSubscriptions: this.getHttpCallbackSubscriptions().length,
      unacknowledgedAnomalies: anomalies.length,
      activeQuests: uniqueQuests.size,
      websocketSubscribers: this.bus.getSubscriberCount(),
      rateLimitViolations: this.rateLimiter.getViolationCount(),
    };
  }
}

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
  status?: 'ONLINE' | 'STANDBY';
  description: string;
}

export interface CrossGameTelemetryEvent {
  id: string;
  gameId: string;
  pilot: string;
  eventType: string;
  summary: string;
  xpAwarded: number;
  timestamp: string;
}

export class GuildManager {
  private members: Map<string, GuildMember> = new Map();
  private games: Map<string, GuildGame> = new Map();
  private telemetryFeed: CrossGameTelemetryEvent[] = [];

  constructor() {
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

  public recordTelemetry(evt: Omit<CrossGameTelemetryEvent, 'id' | 'timestamp'>): CrossGameTelemetryEvent {
    const entry: CrossGameTelemetryEvent = {
      id: `guild-evt-${Date.now().toString().slice(-6)}`,
      timestamp: new Date().toISOString(),
      ...evt
    };
    this.telemetryFeed.unshift(entry);
    if (this.telemetryFeed.length > 50) this.telemetryFeed.pop();

    const m = this.members.get('commander-01');
    if (m && evt.xpAwarded) {
      m.xp += evt.xpAwarded;
    }
    return entry;
  }

  public getTelemetryFeed(): CrossGameTelemetryEvent[] {
    return this.telemetryFeed;
  }
}

import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Persistence Layer — SQLite storage for telemetry events.
 *
 * Provides durable storage for Worldbuilding Engine telemetry events so they
 * survive vessel restarts. Uses better-sqlite3 for synchronous, thread-safe
 * operations in the Node.js single-threaded event loop.
 */
export class TelemetryPersistence {
  private db: Database.Database;
  private initialized = false;

  constructor(dbPath?: string) {
    const resolvedPath = dbPath || path.join(__dirname, '..', 'data', 'telemetry.db');
    this.db = new Database(resolvedPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
  }

  /**
   * Initialize the database schema. Idempotent — safe to call multiple times.
   */
  public init(): void {
    if (this.initialized) return;

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS telemetry_events (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        source_vessel TEXT NOT NULL,
        source_port INTEGER NOT NULL,
        event_type TEXT NOT NULL,
        summary TEXT NOT NULL,
        telemetry_data TEXT,
        magnitude REAL,
        game_id TEXT,
        pilot TEXT,
        xp_awarded INTEGER,
        pillar TEXT NOT NULL,
        created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE INDEX IF NOT EXISTS idx_events_pillar ON telemetry_events(pillar);
      CREATE INDEX IF NOT EXISTS idx_events_event_type ON telemetry_events(event_type);
      CREATE INDEX IF NOT EXISTS idx_events_source ON telemetry_events(source_vessel);
      CREATE INDEX IF NOT EXISTS idx_events_timestamp ON telemetry_events(timestamp);

      CREATE TABLE IF NOT EXISTS subscriptions (
        id TEXT PRIMARY KEY,
        vessel_id TEXT NOT NULL,
        callback_url TEXT NOT NULL,
        subscribed_pillars TEXT,
        subscribed_event_types TEXT,
        active INTEGER DEFAULT 1,
        created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE INDEX IF NOT EXISTS idx_subscriptions_vessel ON subscriptions(vessel_id);
      CREATE INDEX IF NOT EXISTS idx_subscriptions_active ON subscriptions(active);
    `);

    this.initialized = true;
    console.log(`[TelemetryPersistence] Database initialized`);
  }

  /**
   * Insert a telemetry event into the persistent store.
   */
  public insertEvent(event: {
    id: string;
    timestamp: string;
    sourceVessel: string;
    sourcePort: number;
    eventType: string;
    summary: string;
    telemetryData?: string;
    magnitude?: number;
    gameId?: string;
    pilot?: string;
    xpAwarded?: number;
    pillar: string;
  }): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO telemetry_events
        (id, timestamp, source_vessel, source_port, event_type, summary, telemetry_data, magnitude, game_id, pilot, xp_awarded, pillar)
      VALUES
        (@id, @timestamp, @sourceVessel, @sourcePort, @eventType, @summary, @telemetryData, @magnitude, @gameId, @pilot, @xpAwarded, @pillar)
    `);

    stmt.run({
      id: event.id,
      timestamp: event.timestamp,
      sourceVessel: event.sourceVessel,
      sourcePort: event.sourcePort,
      eventType: event.eventType,
      summary: event.summary,
      telemetryData: event.telemetryData || null,
      magnitude: event.magnitude || null,
      gameId: event.gameId || null,
      pilot: event.pilot || null,
      xpAwarded: event.xpAwarded || null,
      pillar: event.pillar,
    });
  }

  /**
   * Query recent telemetry events with optional filters.
   */
  public queryEvents(options?: {
    limit?: number;
    pillars?: string[];
    eventTypes?: string[];
    sourceVessel?: string;
  }): Array<{
    id: string;
    timestamp: string;
    source_vessel: string;
    source_port: number;
    event_type: string;
    summary: string;
    telemetry_data: string | null;
    magnitude: number | null;
    game_id: string | null;
    pilot: string | null;
    xp_awarded: number | null;
    pillar: string;
  }> {
    const limit = options?.limit || 50;
    let query = 'SELECT * FROM telemetry_events';
    const conditions: string[] = [];
    const params: Record<string, unknown> = {};

    if (options?.pillars && options.pillars.length > 0) {
      const placeholders = options.pillars.map(() => '?').join(', ');
      conditions.push(`pillar IN (${placeholders})`);
      Object.assign(params, options.pillars);
    }

    if (options?.eventTypes && options.eventTypes.length > 0) {
      const placeholders = options.eventTypes.map(() => '?').join(', ');
      conditions.push(`event_type IN (${placeholders})`);
    }

    if (options?.sourceVessel) {
      conditions.push('source_vessel = ?');
    }

    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }

    query += ' ORDER BY timestamp DESC LIMIT ?';

    const stmt = this.db.prepare(query);
    const queryParams: unknown[] = [];

    if (options?.pillars && options.pillars.length > 0) {
      queryParams.push(...options.pillars);
    }
    if (options?.eventTypes && options.eventTypes.length > 0) {
      queryParams.push(...options.eventTypes);
    }
    if (options?.sourceVessel) {
      queryParams.push(options.sourceVessel);
    }
    queryParams.push(limit);

    return stmt.all(...queryParams) as Array<{
      id: string;
      timestamp: string;
      source_vessel: string;
      source_port: number;
      event_type: string;
      summary: string;
      telemetry_data: string | null;
      magnitude: number | null;
      game_id: string | null;
      pilot: string | null;
      xp_awarded: number | null;
      pillar: string;
    }>;
  }

  /**
   * Get event count statistics.
   */
  public getStats(): {
    totalEvents: number;
    eventsByPillar: Record<string, number>;
    eventsByType: Record<string, number>;
  } {
    const totalEvents = this.db.prepare('SELECT COUNT(*) as count FROM telemetry_events').get() as { count: number };

    const eventsByPillar = this.db.prepare(
      'SELECT pillar, COUNT(*) as count FROM telemetry_events GROUP BY pillar'
    ).all() as Array<{ pillar: string; count: number }>;

    const eventsByType = this.db.prepare(
      'SELECT event_type, COUNT(*) as count FROM telemetry_events GROUP BY event_type'
    ).all() as Array<{ event_type: string; count: number }>;

    return {
      totalEvents: totalEvents.count,
      eventsByPillar: Object.fromEntries(eventsByPillar.map(e => [e.pillar, e.count])),
      eventsByType: Object.fromEntries(eventsByType.map(e => [e.event_type, e.count])),
    };
  }

  /**
   * Store a subscription record.
   */
  public insertSubscription(sub: {
    id: string;
    vesselId: string;
    callbackUrl: string;
    subscribedPillars: string[];
    subscribedEventTypes: string[];
  }): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO subscriptions
        (id, vessel_id, callback_url, subscribed_pillars, subscribed_event_types, active)
      VALUES
        (@id, @vesselId, @callbackUrl, @subscribedPillars, @subscribedEventTypes, 1)
    `);

    stmt.run({
      id: sub.id,
      vesselId: sub.vesselId,
      callbackUrl: sub.callbackUrl,
      subscribedPillars: JSON.stringify(sub.subscribedPillars),
      subscribedEventTypes: JSON.stringify(sub.subscribedEventTypes),
    });
  }

  /**
   * Query active subscriptions.
   */
  public querySubscriptions(): Array<{
    id: string;
    vessel_id: string;
    callback_url: string;
    subscribed_pillars: string;
    subscribed_event_types: string;
    active: number;
  }> {
    return this.db.prepare(
      'SELECT * FROM subscriptions WHERE active = 1'
    ).all() as Array<{
      id: string;
      vessel_id: string;
      callback_url: string;
      subscribed_pillars: string;
      subscribed_event_types: string;
      active: number;
    }>;
  }

  /**
   * Close the database connection.
   */
  public close(): void {
    this.db.close();
    console.log('[TelemetryPersistence] Database closed');
  }
}

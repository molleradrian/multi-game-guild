import { WebSocket, WebSocketServer } from 'ws';
import { WorldbuildingPillar, TelemetryEventType } from 'aetherium-shared-types';

/**
 * Subscription filter — vessels subscribe to specific pillars and/or event types.
 * An empty filter matches all events.
 */
export interface SubscriptionFilter {
  pillars?: WorldbuildingPillar[];
  eventTypes?: TelemetryEventType[];
}

/**
 * HTTP callback subscription — receives events via HTTP POST to a callback URL.
 */
export interface HttpCallbackSubscription {
  id: string;
  vesselId: string;
  callbackUrl: string;
  filter: SubscriptionFilter;
}

/**
 * A subscriber that receives telemetry events matching its filter.
 */
export interface TelemetrySubscriber {
  id: string;
  filter: SubscriptionFilter;
  onEvent: (event: Record<string, unknown>) => void;
}

/**
 * Telemetry Bus — central event distribution for the Worldbuilding Engine.
 *
 * Features:
 * - Subscription model with pillar and event type filtering
 * - In-memory event buffer (max 100 events) for late-joining subscribers
 * - WebSocket client management for real-time streaming
 * - Fire-and-forget dispatch to registered subscribers
 */
export type PersistenceCallback = (event: Record<string, any>) => void;
export type CallbackStoreCallback = (sub: HttpCallbackSubscription) => void;
export type CallbackQueryCallback = () => HttpCallbackSubscription[];
export type HealthCheckFn = (vesselId: string) => boolean;

export class TelemetryBus {
  private subscribers: Map<string, TelemetrySubscriber> = new Map();
  private httpCallbackSubs: HttpCallbackSubscription[] = [];
  private eventBuffer: Record<string, any>[] = [];
  private readonly maxBuffer = 100;
  private wss: WebSocketServer | null = null;
  private onPersist?: PersistenceCallback;
  private onStoreCallback?: CallbackStoreCallback;
  private queryCallbacks?: CallbackQueryCallback;
  private isForwardingSuspended?: HealthCheckFn;

  /**
   * Initialize WebSocket server for real-time event streaming.
   */
  public initWebSocketServer(server: any, port: number): void {
    this.wss = new WebSocketServer({ server, path: '/ws/telemetry' });

    this.wss.on('connection', (ws: WebSocket, req: any) => {
      const subscriberId = `ws-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const url = new URL(req.url || '/', `http://localhost:${port}`);
      const pillarsParam = url.searchParams.get('pillars');
      const eventTypesParam = url.searchParams.get('eventTypes');

      const filter: SubscriptionFilter = {};
      if (pillarsParam) {
        filter.pillars = pillarsParam.split(',').map(p => p.trim() as WorldbuildingPillar);
      }
      if (eventTypesParam) {
        filter.eventTypes = eventTypesParam.split(',').map(e => e.trim() as TelemetryEventType);
      }

      console.log(`[TelemetryBus] WebSocket subscriber connected: ${subscriberId}`, filter);

      // Send buffered events on connect
      const buffered = this.getBufferedEvents(filter);
      for (const evt of buffered) {
        this.safeSend(ws, evt);
      }

      // Register subscriber
      this.subscribers.set(subscriberId, {
        id: subscriberId,
        filter,
        onEvent: (event) => this.safeSend(ws, event)
      });

      ws.on('close', () => {
        console.log(`[TelemetryBus] WebSocket subscriber disconnected: ${subscriberId}`);
        this.subscribers.delete(subscriberId);
      });

      ws.on('error', (err) => {
        console.error(`[TelemetryBus] WebSocket error for ${subscriberId}:`, err.message);
        this.subscribers.delete(subscriberId);
      });
    });
  }

  /**
   * Subscribe to telemetry events with an optional filter.
   */
  public subscribe(subscriberId: string, filter: SubscriptionFilter, onEvent: (event: Record<string, unknown>) => void): void {
    this.subscribers.set(subscriberId, { id: subscriberId, filter, onEvent });
    console.log(`[TelemetryBus] Subscriber registered: ${subscriberId}`, filter);
  }

  /**
   * Unsubscribe from telemetry events.
   */
  public unsubscribe(subscriberId: string): void {
    this.subscribers.delete(subscriberId);
    console.log(`[TelemetryBus] Subscriber removed: ${subscriberId}`);
  }

  /**
   * Publish a telemetry event to all matching subscribers.
   */
  public publish(event: Record<string, any>): void {
    // Buffer the event
    this.eventBuffer.unshift(event);
    if (this.eventBuffer.length > this.maxBuffer) {
      this.eventBuffer.pop();
    }

    // Persist to SQLite if callback is set
    if (this.onPersist) {
      try {
        this.onPersist(event);
      } catch (err) {
        console.error('[TelemetryBus] Persistence error:', (err as Error).message);
      }
    }

    // Dispatch to matching WebSocket subscribers
    const pillar = event.pillar as WorldbuildingPillar | undefined;
    const eventType = event.eventType as TelemetryEventType | undefined;

    for (const sub of this.subscribers.values()) {
      if (this.matchesFilter(pillar, eventType, sub.filter)) {
        try {
          sub.onEvent(event);
        } catch (err) {
          console.error(`[TelemetryBus] Error dispatching to ${sub.id}:`, (err as Error).message);
        }
      }
    }

    // Dispatch to HTTP callback subscribers
    this.dispatchToHttpCallbacks(event);
  }

  /**
   * Get buffered events matching a filter.
   */
  public getBufferedEvents(filter: SubscriptionFilter): Record<string, any>[] {
    return this.eventBuffer.filter(evt => {
      const pillar = evt.pillar as WorldbuildingPillar | undefined;
      const eventType = evt.eventType as TelemetryEventType | undefined;
      return this.matchesFilter(pillar, eventType, filter);
    });
  }

  /**
   * Get all buffered events (no filter).
   */
  public getAllBufferedEvents(): Record<string, any>[] {
    return [...this.eventBuffer];
  }

  /**
   * Get subscriber count.
   */
  public getSubscriberCount(): number {
    return this.subscribers.size;
  }

  /**
   * Route an event to specific pillar subscribers.
   */
  public routeToPillar(pillar: WorldbuildingPillar, event: Record<string, any>): void {
    event.pillar = pillar;
    this.publish(event);
  }

  /**
   * Set a callback for persisting events to SQLite.
   */
  public setPersistenceCallback(callback: PersistenceCallback): void {
    this.onPersist = callback;
  }

  /**
   * Set a callback for storing HTTP callback subscriptions.
   */
  public setCallbackStoreCallback(callback: CallbackStoreCallback): void {
    this.onStoreCallback = callback;
  }

  /**
   * Set a callback for querying HTTP callback subscriptions.
   */
  public setCallbackQueryCallback(callback: CallbackQueryCallback): void {
    this.queryCallbacks = callback;
  }

  /**
   * Set a health check function to determine if forwarding is suspended for a vessel.
   * When set, HTTP callbacks for suspended vessels will be skipped.
   * Implements Section 9.2: Health Check Fallback.
   */
  public setHealthCheckFn(fn: HealthCheckFn): void {
    this.isForwardingSuspended = fn;
  }

  /**
   * Add an HTTP callback subscription.
   */
  public addHttpCallbackSubscription(sub: HttpCallbackSubscription): void {
    this.httpCallbackSubs.push(sub);
    if (this.onStoreCallback) {
      this.onStoreCallback(sub);
    }
    console.log(`[TelemetryBus] HTTP callback subscription added: ${sub.id} → ${sub.callbackUrl}`);
  }

  /**
   * Remove an HTTP callback subscription by ID.
   */
  public removeHttpCallbackSubscription(id: string): boolean {
    const index = this.httpCallbackSubs.findIndex(s => s.id === id);
    if (index !== -1) {
      this.httpCallbackSubs.splice(index, 1);
      console.log(`[TelemetryBus] HTTP callback subscription removed: ${id}`);
      return true;
    }
    return false;
  }

  /**
   * Get all HTTP callback subscriptions.
   */
  public getHttpCallbackSubscriptions(): HttpCallbackSubscription[] {
    return [...this.httpCallbackSubs];
  }

  /**
   * Dispatch an event to HTTP callback subscribers.
   * Skips subscribers whose vessels have suspended forwarding (Section 9.2).
   */
  public dispatchToHttpCallbacks(event: Record<string, any>): void {
    const pillar = event.pillar as WorldbuildingPillar | undefined;
    const eventType = event.eventType as TelemetryEventType | undefined;

    for (const sub of this.httpCallbackSubs) {
      // Skip if health check says forwarding is suspended for this vessel
      if (this.isForwardingSuspended && this.isForwardingSuspended(sub.vesselId)) {
        continue;
      }
      if (this.matchesFilter(pillar, eventType, sub.filter)) {
        this.fireAndForgetPost(sub.callbackUrl, event);
      }
    }
  }

  private fireAndForgetPost(url: string, data: Record<string, any>): void {
    try {
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(2000)
      }).catch(() => {});
    } catch {
      // Fire-and-forget: ignore errors
    }
  }

  private matchesFilter(
    pillar: WorldbuildingPillar | undefined,
    eventType: TelemetryEventType | undefined,
    filter: SubscriptionFilter
  ): boolean {
    if (filter.pillars && filter.pillars.length > 0) {
      if (!pillar || !filter.pillars.includes(pillar)) return false;
    }
    if (filter.eventTypes && filter.eventTypes.length > 0) {
      if (!eventType || !filter.eventTypes.includes(eventType)) return false;
    }
    return true;
  }

  private safeSend(ws: WebSocket, data: Record<string, unknown>): void {
    try {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(data));
      }
    } catch {
      // Fire-and-forget: ignore send errors
    }
  }
}

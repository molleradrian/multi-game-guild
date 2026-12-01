import {
  HealthMonitorConfig,
  HealthProbeResult,
  VesselHealthStatus,
  FleetHealthSnapshot,
  HealthStatusChangeEvent,
  WorldbuildingPillar,
} from 'aetherium-shared-types';

/**
 * Default configuration for the health monitor.
 * Matches Section 9.2: multi-game-guild probes health every 8 seconds.
 */
const defaultConfig: HealthMonitorConfig = {
  probeIntervalMs: 8000,
  probeTimeoutMs: 2000,
  failureThreshold: 3,
  recoveryThreshold: 2,
};

/**
 * A vessel entry that the health monitor tracks.
 */
interface MonitoredVessel {
  vesselId: string;
  port: number;
  healthPath: string;
  primaryPillar: WorldbuildingPillar;
}

/**
 * Automated health monitor for the Worldbuilding Engine.
 *
 * Probes all registered vessels at configurable intervals, tracks consecutive
 * failures, and enforces the failover protocol from Section 9.2:
 * - After N consecutive failures, marks vessel as STANDBY and suspends forwarding
 * - After M consecutive successes, recovers vessel to ONLINE and resumes forwarding
 *
 * Emits HealthStatusChangeEvent on every status transition.
 */
export class HealthMonitor {
  private vessels: Map<string, MonitoredVessel> = new Map();
  private healthStatus: Map<string, VesselHealthStatus> = new Map();
  private config: HealthMonitorConfig;
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private statusChangeListeners: Array<(event: HealthStatusChangeEvent) => void> = [];
  private consecutiveSuccesses: Map<string, number> = new Map();

  constructor(config?: Partial<HealthMonitorConfig>) {
    this.config = { ...defaultConfig, ...config };
  }

  /**
   * Register a vessel for health monitoring.
   */
  public registerVessel(vessel: {
    vesselId: string;
    port: number;
    healthPath: string;
    primaryPillar: WorldbuildingPillar;
  }): void {
    this.vessels.set(vessel.vesselId, {
      vesselId: vessel.vesselId,
      port: vessel.port,
      healthPath: vessel.healthPath,
      primaryPillar: vessel.primaryPillar,
    });

    // Initialize health status as ONLINE (optimistic)
    this.healthStatus.set(vessel.vesselId, {
      vesselId: vessel.vesselId,
      port: vessel.port,
      status: 'ONLINE',
      consecutiveFailures: 0,
      lastSuccess: null,
      lastFailure: null,
      primaryPillar: vessel.primaryPillar,
      forwardingSuspended: false,
    });

    this.consecutiveSuccesses.set(vessel.vesselId, 0);
  }

  /**
   * Register multiple vessels at once.
   */
  public registerVessels(vessels: Array<{
    vesselId: string;
    port: number;
    healthPath: string;
    primaryPillar: WorldbuildingPillar;
  }>): void {
    for (const v of vessels) {
      this.registerVessel(v);
    }
  }

  /**
   * Start the automated health probe loop.
   */
  public start(): void {
    if (this.intervalId !== null) {
      return; // Already running
    }
    this.intervalId = setInterval(() => {
      this.probeAll().catch(() => {});
    }, this.config.probeIntervalMs);

    // Run initial probe immediately
    this.probeAll().catch(() => {});
  }

  /**
   * Stop the automated health probe loop.
   */
  public stop(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  /**
   * Probe all registered vessels and update health status.
   */
  private async probeAll(): Promise<void> {
    const probes: Promise<void>[] = [];

    for (const [id, vessel] of this.vessels) {
      probes.push(this.probeVessel(vessel).catch(() => {}));
    }

    await Promise.allSettled(probes);
  }

  /**
   * Probe a single vessel and update its health status.
   */
  private async probeVessel(vessel: MonitoredVessel): Promise<void> {
    const result = await this.performProbe(vessel);
    this.updateHealthStatus(vessel.vesselId, result);
  }

  /**
   * Perform an HTTP health probe against a vessel.
   */
  private async performProbe(vessel: MonitoredVessel): Promise<HealthProbeResult> {
    const url = `http://127.0.0.1:${vessel.port}${vessel.healthPath}`;
    const startTime = Date.now();

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.config.probeTimeoutMs);

      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'Accept': 'application/json, text/html, */*' },
      });
      clearTimeout(timer);

      const responseTime = Date.now() - startTime;

      return {
        vesselId: vessel.vesselId,
        port: vessel.port,
        healthy: res.ok,
        responseTimeMs: responseTime,
        statusCode: res.status,
        timestamp: new Date().toISOString(),
      };
    } catch (err: unknown) {
      const responseTime = Date.now() - startTime;

      return {
        vesselId: vessel.vesselId,
        port: vessel.port,
        healthy: false,
        responseTimeMs: responseTime,
        statusCode: 0,
        timestamp: new Date().toISOString(),
      };
    }
  }

  /**
   * Update health status based on probe result.
   * Enforces failover protocol from Section 9.2.
   */
  private updateHealthStatus(vesselId: string, result: HealthProbeResult): void {
    const status = this.healthStatus.get(vesselId);
    if (!status) return;

    const previousStatus = status.status;

    if (result.healthy) {
      // Successful probe
      status.consecutiveFailures = 0;
      status.lastSuccess = result.timestamp;
      status.lastFailure = null;

      // Track consecutive successes for recovery
      const successes = (this.consecutiveSuccesses.get(vesselId) || 0) + 1;
      this.consecutiveSuccesses.set(vesselId, successes);

      // Recovery from STANDBY to ONLINE
      if (previousStatus === 'STANDBY' && successes >= this.config.recoveryThreshold) {
        status.status = 'ONLINE';
        status.forwardingSuspended = false;
        this.consecutiveSuccesses.set(vesselId, 0);

        this.emitStatusChange({
          vesselId,
          previousStatus: 'STANDBY',
          newStatus: 'ONLINE',
          timestamp: result.timestamp,
          reason: `Recovered after ${successes} consecutive successful probes`,
        });
      }
    } else {
      // Failed probe
      status.consecutiveFailures += 1;
      status.lastFailure = result.timestamp;

      // Failover: ONLINE to STANDBY after threshold failures
      if (previousStatus === 'ONLINE' && status.consecutiveFailures >= this.config.failureThreshold) {
        status.status = 'STANDBY';
        status.forwardingSuspended = true;

        this.emitStatusChange({
          vesselId,
          previousStatus: 'ONLINE',
          newStatus: 'STANDBY',
          timestamp: result.timestamp,
          reason: `${status.consecutiveFailures} consecutive failed probes (threshold: ${this.config.failureThreshold})`,
        });
      }

      // STANDBY to OFFLINE if prolonged failure (3x threshold)
      if (previousStatus === 'STANDBY' && status.consecutiveFailures >= this.config.failureThreshold * 3) {
        status.status = 'OFFLINE';

        this.emitStatusChange({
          vesselId,
          previousStatus: 'STANDBY',
          newStatus: 'OFFLINE',
          timestamp: result.timestamp,
          reason: `Prolonged failure: ${status.consecutiveFailures} consecutive failed probes`,
        });
      }
    }
  }

  /**
   * Register a listener for health status change events.
   */
  public onStatusChange(listener: (event: HealthStatusChangeEvent) => void): void {
    this.statusChangeListeners.push(listener);
  }

  /**
   * Emit a health status change event to all listeners.
   */
  private emitStatusChange(event: HealthStatusChangeEvent): void {
    this.statusChangeLog.unshift(event);
    if (this.statusChangeLog.length > 100) {
      this.statusChangeLog.pop();
    }
    for (const listener of this.statusChangeListeners) {
      try {
        listener(event);
      } catch {
        // Fire-and-forget: ignore listener errors
      }
    }
  }

  /**
   * Get the current health status of a vessel.
   */
  public getVesselHealth(vesselId: string): VesselHealthStatus | undefined {
    return this.healthStatus.get(vesselId);
  }

  /**
   * Get health status for all vessels.
   */
  public getAllHealthStatus(): VesselHealthStatus[] {
    return Array.from(this.healthStatus.values());
  }

  /**
   * Get a fleet-wide health snapshot.
   */
  public getFleetSnapshot(): FleetHealthSnapshot {
    const vessels = this.getAllHealthStatus();
    const onlineCount = vessels.filter(v => v.status === 'ONLINE').length;
    const standbyCount = vessels.filter(v => v.status === 'STANDBY').length;
    const offlineCount = vessels.filter(v => v.status === 'OFFLINE').length;
    const total = vessels.length;

    return {
      timestamp: new Date().toISOString(),
      totalVessels: total,
      onlineCount,
      standbyCount,
      offlineCount,
      coherence: total > 0 ? Math.round((onlineCount / total) * 100) : 0,
      vessels,
    };
  }

  /**
   * Check if event forwarding should be suspended for a vessel.
   * Used by TelemetryBus to skip STANDBY/OFFLINE vessels.
   */
  public isForwardingSuspended(vesselId: string): boolean {
    const status = this.healthStatus.get(vesselId);
    return status ? status.forwardingSuspended : true;
  }

  /**
   * Get vessels that are currently accepting events (not suspended).
   */
  public getActiveVessels(): string[] {
    return this.getAllHealthStatus()
      .filter(v => !v.forwardingSuspended)
      .map(v => v.vesselId);
  }

  /**
   * Manually override a vessel's status (for admin operations).
   */
  public overrideStatus(vesselId: string, status: 'ONLINE' | 'STANDBY' | 'OFFLINE'): boolean {
    const current = this.healthStatus.get(vesselId);
    if (!current) return false;

    const previousStatus = current.status;
    current.status = status;
    current.forwardingSuspended = status !== 'ONLINE';

    if (previousStatus !== status) {
      this.emitStatusChange({
        vesselId,
        previousStatus,
        newStatus: status,
        timestamp: new Date().toISOString(),
        reason: 'Manual override',
      });
    }

    return true;
  }

  /**
   * Get the current configuration.
   */
  public getConfig(): HealthMonitorConfig {
    return { ...this.config };
  }

  /**
   * Update configuration (takes effect on next probe cycle).
   */
  public updateConfig(config: Partial<HealthMonitorConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Get recent status change events log.
   */
  private statusChangeLog: HealthStatusChangeEvent[] = [];

  /**
   * Override emit to also log events.
   */
  private _originalEmitStatusChange?: (event: HealthStatusChangeEvent) => void;

  /**
   * Get the status change log.
   */
  public getStatusChangeLog(limit?: number): HealthStatusChangeEvent[] {
    const log = this.statusChangeLog;
    if (limit) {
      return log.slice(0, limit);
    }
    return log;
  }
}

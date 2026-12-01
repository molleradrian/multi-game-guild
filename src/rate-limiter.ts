/**
 * Rate limiter for the Worldbuilding Engine telemetry endpoints.
 *
 * Enforces per-source rate limits using a sliding window algorithm.
 * Used to prevent telemetry flooding and protect the telemetry bus.
 */

import type { RateLimitConfig, RateLimitStatus } from 'aetherium-shared-types';

interface RateLimitWindow {
  count: number;
  windowStart: number;
}

export class RateLimiter {
  private windows: Map<string, RateLimitWindow> = new Map();
  private config: RateLimitConfig;
  private violationCount = 0;

  constructor(config?: Partial<RateLimitConfig>) {
    this.config = {
      maxRequests: config?.maxRequests || 60,
      windowMs: config?.windowMs || 60000,
      enabled: config?.enabled ?? true,
      endpoints: config?.endpoints || [],
    };
  }

  /**
   * Get the current configuration.
   */
  public getConfig(): RateLimitConfig {
    return { ...this.config };
  }

  /**
   * Update the rate limiter configuration at runtime.
   */
  public updateConfig(config: Partial<RateLimitConfig>): void {
    if (config.maxRequests !== undefined) this.config.maxRequests = config.maxRequests;
    if (config.windowMs !== undefined) this.config.windowMs = config.windowMs;
    if (config.enabled !== undefined) this.config.enabled = config.enabled;
    if (config.endpoints !== undefined) this.config.endpoints = config.endpoints;
  }

  /**
   * Check if a request from the given source should be rate limited.
   * Returns true if the request is allowed, false if rate limited.
   */
  public isAllowed(source: string, endpoint: string): boolean {
    if (!this.config.enabled) return true;

    // If endpoints list is non-empty, only rate limit those endpoints
    if (this.config.endpoints.length > 0 && !this.config.endpoints.includes(endpoint)) {
      return true;
    }

    const now = Date.now();
    const window = this.windows.get(source);

    if (!window || (now - window.windowStart) > this.config.windowMs) {
      // Start a new window
      this.windows.set(source, { count: 1, windowStart: now });
      return true;
    }

    // Clean up old windows periodically
    if (window.count >= this.config.maxRequests) {
      this.violationCount++;
      return false;
    }

    window.count++;
    return true;
  }

  /**
   * Get the rate limit status for a source.
   */
  public getStatus(source: string): RateLimitStatus | null {
    const window = this.windows.get(source);
    if (!window) return null;

    const now = Date.now();
    const elapsed = now - window.windowStart;
    const expired = elapsed > this.config.windowMs;

    const requestCount = expired ? 0 : window.count;
    const limited = requestCount >= this.config.maxRequests;

    return {
      source,
      requestCount,
      windowStart: new Date(window.windowStart).toISOString(),
      limited,
      remaining: Math.max(0, this.config.maxRequests - requestCount),
    };
  }

  /**
   * Get all rate limit statuses.
   */
  public getAllStatuses(): RateLimitStatus[] {
    const statuses: RateLimitStatus[] = [];
    for (const [source] of this.windows) {
      const status = this.getStatus(source);
      if (status) statuses.push(status);
    }
    return statuses;
  }

  /**
   * Get the number of rate limit violations in the current session.
   */
  public getViolationCount(): number {
    return this.violationCount;
  }

  /**
   * Reset all rate limit windows.
   */
  public reset(): void {
    this.windows.clear();
    this.violationCount = 0;
  }

  /**
   * Clean up expired windows to prevent memory leaks.
   */
  public cleanup(): void {
    const now = Date.now();
    for (const [source, window] of this.windows) {
      if ((now - window.windowStart) > this.config.windowMs) {
        this.windows.delete(source);
      }
    }
  }
}

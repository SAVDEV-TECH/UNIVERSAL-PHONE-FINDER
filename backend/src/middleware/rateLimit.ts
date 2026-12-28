export interface RateLimitCheck {
  allowed: boolean;
  retryAfterSeconds?: number;
  reason?: 'cooldown' | 'hourly_limit';
}

/**
 * Abuse-prevention limiter for remote Find commands (Section 12):
 * - Enforces a short per-target cooldown so a phone cannot be repeatedly rung without pause.
 * - Enforces an hourly cap per sender-to-target pair to prevent harassment.
 */
export class FindCommandLimiter {
  private readonly history = new Map<string, number[]>();
  private readonly lastTargetRing = new Map<string, number>();

  constructor(
    private readonly cooldownSeconds: number,
    private readonly maxPerHour: number,
  ) {}

  check(senderDeviceId: string, targetDeviceId: string, nowMs: number): RateLimitCheck {
    const lastRing = this.lastTargetRing.get(targetDeviceId);
    if (lastRing !== undefined) {
      const elapsedSec = (nowMs - lastRing) / 1000;
      if (elapsedSec < this.cooldownSeconds) {
        return {
          allowed: false,
          reason: 'cooldown',
          retryAfterSeconds: Math.ceil(this.cooldownSeconds - elapsedSec),
        };
      }
    }

    const pairKey = `${senderDeviceId}:${targetDeviceId}`;
    const cutoff = nowMs - 3600 * 1000;
    const timestamps = (this.history.get(pairKey) ?? []).filter((t) => t > cutoff);
    this.history.set(pairKey, timestamps);

    if (timestamps.length >= this.maxPerHour) {
      const oldest = timestamps[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + 3600 * 1000 - nowMs) / 1000));
      return {
        allowed: false,
        reason: 'hourly_limit',
        retryAfterSeconds,
      };
    }

    return { allowed: true };
  }

  record(senderDeviceId: string, targetDeviceId: string, nowMs: number): void {
    this.lastTargetRing.set(targetDeviceId, nowMs);
    const pairKey = `${senderDeviceId}:${targetDeviceId}`;
    const cutoff = nowMs - 3600 * 1000;
    const timestamps = (this.history.get(pairKey) ?? []).filter((t) => t > cutoff);
    timestamps.push(nowMs);
    this.history.set(pairKey, timestamps);
  }
}

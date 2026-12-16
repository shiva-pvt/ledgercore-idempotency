import { createHash } from "node:crypto";

function canonicalize(value) {
  if (typeof value === "bigint") {
    return `${value.toString()}n`;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === "object") {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) {
        sorted[key] = canonicalize(value[key]);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Computes deterministic SHA-256 fingerprint of a JSON-like or BigInt payload.
 */
export function fingerprintPayload(payload) {
  const canonical = JSON.stringify(canonicalize(payload ?? null));
  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Stripe-inspired idempotency key store preventing duplicate side effects,
 * detecting conflicting payload reuse on the same key, and expiring stale keys.
 */
export class IdempotencyStore {
  constructor({ ttlMs = Infinity, clock = () => Date.now() } = {}) {
    if (ttlMs !== Infinity && (!Number.isFinite(ttlMs) || ttlMs <= 0)) {
      throw new RangeError("ttlMs must be Infinity or a positive finite number");
    }
    this.ttlMs = ttlMs;
    this.clock = clock;
    this.records = new Map();
  }

  pruneExpired() {
    if (this.ttlMs === Infinity) return 0;
    const now = this.clock();
    let removed = 0;
    for (const [key, rec] of this.records.entries()) {
      if (rec.state === "COMPLETED" && rec.expiresAt <= now) {
        this.records.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  async execute(key, payload, handler) {
    if (!key || typeof key !== "string") {
      throw new Error("Idempotency key must be a non-empty string");
    }
    const now = this.clock();
    const digest = fingerprintPayload(payload);
    const existing = this.records.get(key);

    if (existing) {
      if (existing.state === "COMPLETED" && existing.expiresAt <= now) {
        this.records.delete(key);
      } else {
        if (existing.digest !== digest) {
          const err = new Error(`Idempotency conflict: key '${key}' reused with different payload`);
          err.statusCode = 409;
          throw err;
        }
        if (existing.state === "IN_PROGRESS") {
          const err = new Error(`Request with key '${key}' is currently in progress`);
          err.statusCode = 425;
          throw err;
        }
        return { replayed: true, result: existing.result };
      }
    }

    this.records.set(key, { state: "IN_PROGRESS", digest, result: null, expiresAt: Infinity });
    try {
      const result = await handler();
      const expiresAt = this.ttlMs === Infinity ? Infinity : this.clock() + this.ttlMs;
      this.records.set(key, { state: "COMPLETED", digest, result, expiresAt });
      return { replayed: false, result };
    } catch (error) {
      this.records.delete(key);
      throw error;
    }
  }
}

import { createHash } from "node:crypto";

/**
 * Computes deterministic SHA-256 fingerprint of a JSON-serializable payload.
 */
export function fingerprintPayload(payload) {
  const canonical = JSON.stringify(payload, Object.keys(payload || {}).sort());
  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Stripe-inspired idempotency key store preventing duplicate side effects
 * and detecting conflicting payload reuse on the same key.
 */
export class IdempotencyStore {
  constructor() {
    this.records = new Map();
  }

  async execute(key, payload, handler) {
    if (!key || typeof key !== "string") {
      throw new Error("Idempotency key must be a non-empty string");
    }
    const digest = fingerprintPayload(payload);
    const existing = this.records.get(key);

    if (existing) {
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

    this.records.set(key, { state: "IN_PROGRESS", digest, result: null });
    try {
      const result = await handler();
      this.records.set(key, { state: "COMPLETED", digest, result });
      return { replayed: false, result };
    } catch (error) {
      this.records.delete(key);
      throw error;
    }
  }
}

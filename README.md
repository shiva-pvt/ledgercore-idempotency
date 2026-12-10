# LedgerCore Idempotency

<p align="left">
  <img src="https://img.shields.io/badge/Domain-FinTech_Core-10B981?style=flat-square" alt="FinTech Core"/>
  <img src="https://img.shields.io/badge/Node.js-20%2B_ESM-339933?style=flat-square" alt="Node.js"/>
  <img src="https://img.shields.io/badge/License-MIT-0EA5E9?style=flat-square" alt="MIT"/>
</p>

**LedgerCore Idempotency** provides Stripe-grade **idempotent payment execution** paired with a **BigInt double-entry accounting ledger** that guarantees zero floating-point rounding drift and strict `debits == credits` conservation.

```mermaid
flowchart LR
  Req["Payment Request + Key"] --> Store["IdempotencyStore (SHA-256 Fingerprint)"]
  Store -->|Mismatch| Conflict["409 Idempotency Conflict"]
  Store -->|Replay| Cached["Cached Result (0 Side Effects)"]
  Store -->|New| Ledger["DoubleEntryLedger (BigInt Conservation)"]
```

## Quickstart

```bash
npm test
```

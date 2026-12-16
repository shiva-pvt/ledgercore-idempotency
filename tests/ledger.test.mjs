import test from "node:test";
import assert from "node:assert/strict";
import { DoubleEntryLedger, IdempotencyStore } from "../src/index.mjs";

test("DoubleEntryLedger enforces balanced postings and zero-sum global invariant", () => {
  const ledger = new DoubleEntryLedger();
  ledger.createAccount("treasury", "USD");
  ledger.createAccount("merchant", "USD");

  ledger.postEntry({
    description: "Settlement payout",
    currency: "USD",
    postings: [
      { accountId: "treasury", side: "DEBIT", amountMinor: 12550n },
      { accountId: "merchant", side: "CREDIT", amountMinor: 12550n },
    ],
  });

  assert.equal(ledger.accounts.get("treasury").balanceMinor, -12550n);
  assert.equal(ledger.accounts.get("merchant").balanceMinor, 12550n);
  assert.equal(ledger.verifyGlobalInvariant("USD"), true);

  assert.throws(() =>
    ledger.postEntry({
      currency: "USD",
      postings: [
        { accountId: "treasury", side: "DEBIT", amountMinor: 100n },
        { accountId: "merchant", side: "CREDIT", amountMinor: 99n },
      ],
    })
  );
});

test("IdempotencyStore replays identical requests and rejects payload conflicts", async () => {
  const store = new IdempotencyStore();
  let calls = 0;

  const first = await store.execute("idem-001", { amount: 500, to: "acct_1" }, async () => {
    calls += 1;
    return { txId: "tx_123" };
  });
  const second = await store.execute("idem-001", { to: "acct_1", amount: 500 }, async () => {
    calls += 1;
    return { txId: "tx_999" };
  });

  assert.equal(calls, 1);
  assert.equal(first.replayed, false);
  assert.equal(second.replayed, true);
  assert.equal(second.result.txId, "tx_123");

  await assert.rejects(
    () => store.execute("idem-001", { amount: 999, to: "acct_1" }, async () => ({})),
    (err) => err.statusCode === 409
  );
});

test("DoubleEntryLedger supports append-only entry reversal while preserving zero-sum invariant", () => {
  const ledger = new DoubleEntryLedger();
  ledger.createAccount("cash", "EUR");
  ledger.createAccount("revenue", "EUR");

  const original = ledger.postEntry({
    description: "Invoice #42",
    currency: "EUR",
    postings: [
      { accountId: "cash", side: "DEBIT", amountMinor: 4500n },
      { accountId: "revenue", side: "CREDIT", amountMinor: 4500n },
    ],
  });
  assert.equal(ledger.getBalance("cash"), -4500n);
  assert.equal(ledger.getBalance("revenue"), 4500n);

  ledger.reverseEntry(original.id, "Refund invoice #42");
  assert.equal(ledger.getBalance("cash"), 0n);
  assert.equal(ledger.getBalance("revenue"), 0n);
  assert.equal(ledger.verifyGlobalInvariant("EUR"), true);
  assert.equal(ledger.entries.length, 2);
});

test("IdempotencyStore hashes nested/BigInt payloads canonically, enforces 425 lock, and expires TTL", async () => {
  let now = 1000;
  const store = new IdempotencyStore({ ttlMs: 500, clock: () => now });

  let release;
  const inflight = store.execute(
    "idem-lock",
    { meta: { b: 2, a: 1 }, amount: 100n },
    () => new Promise((resolve) => { release = resolve; })
  );

  await assert.rejects(
    () => store.execute("idem-lock", { amount: 100n, meta: { a: 1, b: 2 } }, async () => "dup"),
    (err) => err.statusCode === 425
  );

  release({ status: "settled" });
  assert.deepEqual(await inflight, { replayed: false, result: { status: "settled" } });

  const replayed = await store.execute(
    "idem-lock",
    { amount: 100n, meta: { a: 1, b: 2 } },
    async () => ({ status: "should-not-run" })
  );
  assert.equal(replayed.replayed, true);

  await assert.rejects(
    () => store.execute("idem-lock", { amount: 100n, meta: { a: 1, b: 999 } }, async () => ({})),
    (err) => err.statusCode === 409
  );

  now = 1600;
  assert.equal(store.pruneExpired(), 1);
  const fresh = await store.execute(
    "idem-lock",
    { amount: 100n, meta: { a: 1, b: 2 } },
    async () => ({ status: "re-executed" })
  );
  assert.equal(fresh.replayed, false);
  assert.equal(fresh.result.status, "re-executed");
});

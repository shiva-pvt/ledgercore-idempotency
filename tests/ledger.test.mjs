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

import { randomUUID } from "node:crypto";

/**
 * Double-entry accounting ledger enforcing exact BigInt minor-unit conservation
 * (sum of debits == sum of credits for every journal entry).
 */
export class DoubleEntryLedger {
  constructor() {
    this.accounts = new Map();
    this.entries = [];
  }

  createAccount(id, currency = "USD") {
    if (typeof id !== "string" || !id.trim()) {
      throw new TypeError("Account id must be a non-empty string");
    }
    if (this.accounts.has(id)) {
      throw new Error(`Account '${id}' already exists`);
    }
    const account = { id, currency: currency.toUpperCase(), balanceMinor: 0n };
    this.accounts.set(id, account);
    return account;
  }

  getBalance(id) {
    const account = this.accounts.get(id);
    if (!account) {
      throw new Error(`Unknown account '${id}'`);
    }
    return account.balanceMinor;
  }

  postEntry({ description = "", currency = "USD", postings }) {
    if (!Array.isArray(postings) || postings.length < 2) {
      throw new Error("Journal entry requires at least 2 postings");
    }
    const curr = currency.toUpperCase();
    let debitSum = 0n;
    let creditSum = 0n;

    for (const p of postings) {
      const account = this.accounts.get(p.accountId);
      if (!account) {
        throw new Error(`Unknown account '${p.accountId}'`);
      }
      if (account.currency !== curr) {
        throw new Error(`Currency mismatch for '${p.accountId}': expected ${curr}, got ${account.currency}`);
      }
      const amount = BigInt(p.amountMinor);
      if (amount <= 0n) {
        throw new RangeError("Posting amountMinor must be > 0");
      }
      if (p.side === "DEBIT") {
        debitSum += amount;
      } else if (p.side === "CREDIT") {
        creditSum += amount;
      } else {
        throw new Error(`Invalid posting side '${p.side}'`);
      }
    }

    if (debitSum !== creditSum) {
      throw new Error(`Unbalanced journal entry: debits (${debitSum}) != credits (${creditSum})`);
    }

    for (const p of postings) {
      const account = this.accounts.get(p.accountId);
      const amount = BigInt(p.amountMinor);
      account.balanceMinor += p.side === "DEBIT" ? -amount : amount;
    }

    const entry = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      currency: curr,
      description,
      postings: postings.map((p) => ({ ...p, amountMinor: BigInt(p.amountMinor).toString() })),
    };
    this.entries.push(entry);
    return entry;
  }

  reverseEntry(entryId, description = "") {
    const original = this.entries.find((e) => e.id === entryId);
    if (!original) {
      throw new Error(`Journal entry '${entryId}' not found`);
    }
    return this.postEntry({
      description: description || `Reversal of ${entryId}`,
      currency: original.currency,
      postings: original.postings.map((p) => ({
        accountId: p.accountId,
        side: p.side === "DEBIT" ? "CREDIT" : "DEBIT",
        amountMinor: BigInt(p.amountMinor),
      })),
    });
  }

  verifyGlobalInvariant(currency = "USD") {
    const curr = currency.toUpperCase();
    let net = 0n;
    for (const acc of this.accounts.values()) {
      if (acc.currency === curr) {
        net += acc.balanceMinor;
      }
    }
    return net === 0n;
  }
}

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  amountMatches,
  checkoutTokenMatches,
  formatAmountBdt,
  hashCheckoutToken,
  newTranId,
  sslcommerzConfig,
} from "./sslcommerz";

describe("sslcommerz helpers", () => {
  it("keeps tran_id within the 30 character gateway limit", () => {
    const id = newTranId();
    assert.ok(id.length <= 30);
    assert.match(id, /^COS[0-9A-Z]+$/);
  });

  it("formats plan prices as SSLCommerz decimal amounts", () => {
    assert.equal(formatAmountBdt(1499), "1499.00");
    assert.equal(amountMatches(1499, "1499.00"), true);
    assert.equal(amountMatches(1499, "1500.00"), false);
  });

  it("matches a checkout token only against its hash", () => {
    const token = "abc123";
    assert.equal(checkoutTokenMatches(token, hashCheckoutToken(token)), true);
    assert.equal(checkoutTokenMatches("nope", hashCheckoutToken(token)), false);
  });

  it("defaults sandbox credentials when none are configured", () => {
    const cfg = sslcommerzConfig({ SSLCOMMERZ_SANDBOX: "true" });
    assert.equal(cfg.sandbox, true);
    assert.equal(cfg.storeId, "testbox");
    assert.match(cfg.initUrl, /sandbox\.sslcommerz\.com/);
  });
});

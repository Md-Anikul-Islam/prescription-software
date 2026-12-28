import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { RedisService } from "../redis/redis.service";
import { BillingCheckoutService } from "./billing-checkout.service";
import { gatewayReady } from "./sslcommerz";

const EVERY_MS = 5 * 60_000;

/**
 * Finishes payments whose confirmation got lost: the clinic paid, but the
 * check with SSLCommerz failed or its message never came. PostgreSQL is the
 * list of work, so nothing is lost in a restart.
 */
@Injectable()
export class PaymentRetryService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PaymentRetryService.name);
  private timer?: ReturnType<typeof setInterval>;
  private busy = false;

  constructor(
    private readonly checkout: BillingCheckoutService,
    private readonly redis: RedisService,
  ) {}

  onModuleInit() {
    if (!gatewayReady() || process.env.PAYMENT_RETRY === "0") return;
    this.timer = setInterval(() => void this.run(), EVERY_MS);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async run() {
    if (this.busy) return;
    this.busy = true;
    try {
      // One server per turn. Should two run anyway, a payment is still activated only once.
      if (!(await this.redis.claim("payment-retry", EVERY_MS - 10_000))) return;
      const done = await this.checkout.retryPending();
      if (done.checked) this.log.log(`Payments checked again: ${done.checked}, confirmed: ${done.paid}, held for review: ${done.review}`);
    } catch (err) {
      this.log.error(`Payment check failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      this.busy = false;
    }
  }
}

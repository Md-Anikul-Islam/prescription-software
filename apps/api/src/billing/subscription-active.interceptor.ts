import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import { User } from "@prisma/client";
import { Observable, from, switchMap } from "rxjs";
import { PrismaService } from "../prisma/prisma.service";
import { assertClinicSubscriptionActive } from "./billing.module";

function isPaywallExempt(url: string): boolean {
  const path = (url || "").split("?")[0];
  return (
    path.startsWith("/auth") ||
    path.startsWith("/billing") ||
    path.startsWith("/health") ||
    path.startsWith("/ready") ||
    path.startsWith("/prescriptions/share") ||
    path.startsWith("/prescriptions/verify") ||
    path === "/org/public" ||
    path.startsWith("/releases") ||
    path.startsWith("/updates")
  );
}

/** Clinical APIs stay closed until the clinic plan is ACTIVE. Billing and profile stay open. */
@Injectable()
export class SubscriptionActiveInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<{
      originalUrl?: string;
      url?: string;
      user?: User;
    }>();
    const user = req.user;
    if (!user) return next.handle();
    const path = req.originalUrl || req.url || "";
    if (isPaywallExempt(path)) return next.handle();
    return from(
      assertClinicSubscriptionActive(this.prisma, user).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : "Clinic subscription is inactive";
        throw new ForbiddenException(msg);
      })
    ).pipe(switchMap(() => next.handle()));
  }
}

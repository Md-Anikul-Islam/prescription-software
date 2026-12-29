import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Role, User } from "@prisma/client";
import { Observable, from, switchMap } from "rxjs";
import { loadOrgControls } from "../org/org.module";
import { PrismaService } from "../prisma/prisma.service";

const WRITE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Paths that must stay writable during maintenance (login, health, public Rx). */
function isExemptPath(url: string): boolean {
  const path = (url || "").split("?")[0];
  return (
    path.startsWith("/auth") ||
    path.startsWith("/health") ||
    path.startsWith("/ready") ||
    path.startsWith("/prescriptions/share") ||
    path.startsWith("/prescriptions/verify") ||
    path === "/org/public" ||
    path === "/org/sponsor/login"
  );
}

/**
 * When org.controls.v1 maintenanceMode is on, block mutating API calls
 * except Super Admin and a small exempt set (auth / health / public share).
 */
@Injectable()
export class MaintenanceInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<{
      method?: string;
      url?: string;
      originalUrl?: string;
      user?: User;
    }>();
    return from(this.assertWritable(req)).pipe(switchMap(() => next.handle()));
  }

  private async assertWritable(req: {
    method?: string;
    url?: string;
    originalUrl?: string;
    user?: User;
  }) {
    const method = String(req.method || "GET").toUpperCase();
    if (!WRITE.has(method)) return;
    const url = String(req.originalUrl || req.url || "");
    if (isExemptPath(url)) return;

    const controls = await loadOrgControls(this.prisma);
    if (!controls.maintenanceMode) return;
    if (req.user?.role === Role.SUPER_ADMIN) return;

    throw new ServiceUnavailableException(
      controls.bannerMessage?.trim() ||
        "Clinic is in maintenance mode — writes are locked by Super Admin"
    );
  }
}

import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { cacheStats } from "../common/shared-cache";

@Controller()
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Get("health")
  health() {
    return {
      status: "ok",
      service: "clinical-os-api",
      instance: process.env.INSTANCE_ID || "api",
      ts: new Date().toISOString(),
    };
  }

  @Get("ready")
  async ready() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      // Ready even when Redis is down: clinics can still work without it.
      return { status: "ready", db: true, redis: this.redis.state(), cache: cacheStats() };
    } catch {
      throw new ServiceUnavailableException({ status: "not_ready", db: false });
    }
  }
}

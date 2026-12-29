import { Global, Module } from "@nestjs/common";
import { RateLimiter } from "../common/rate-limit";
import { useSharedCache } from "../common/shared-cache";
import { RedisService } from "./redis.service";

@Global()
@Module({ providers: [RedisService, RateLimiter], exports: [RedisService, RateLimiter] })
export class RedisModule {
  constructor(redis: RedisService) {
    useSharedCache(redis);
  }
}

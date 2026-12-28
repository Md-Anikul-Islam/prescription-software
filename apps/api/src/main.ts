import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { existsSync, mkdirSync } from "node:fs";
import { AppModule } from "./app.module";
import {
  desktopUpdateRoot,
  ensureDesktopUpdateRoot,
  feedPublicPrefix,
} from "./releases/desktop-update.store";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Ends live streams and closes connections on a deploy.
  app.enableShutdownHooks();
  // Browsers and proxies must not reuse API data. Routes that intentionally
  // cache public files replace this header themselves.
  app.use((_req: unknown, res: { setHeader(name: string, value: string): void }, next: () => void) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  // Proxies in front of the API (nginx = 1). Rate limits use req.ip, so a wrong number
  // either blocks everyone together or lets callers invent their address.
  app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS ?? 1));
  // Print profiles carry header/footer images as data URLs (capped at 3 MB in the service).
  app.useBodyParser("json", { limit: "4mb" });
  // SSLCommerz success / fail / cancel / IPN posts application/x-www-form-urlencoded.
  app.useBodyParser("urlencoded", { extended: true, limit: "1mb" });

  const origins = (process.env.CORS_ORIGINS || "*")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  app.enableCors({
    origin: origins.includes("*") ? true : origins,
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    })
  );

  // electron-updater generic feed: latest.yml + NSIS (+ blockmap)
  const updateRoot = ensureDesktopUpdateRoot();
  if (!existsSync(updateRoot)) mkdirSync(updateRoot, { recursive: true });
  app.useStaticAssets(desktopUpdateRoot(), {
    prefix: feedPublicPrefix(),
    setHeaders: (res, filePath) => {
      // Installers / yml must be fetchable cross-origin from Electron.
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Cache-Control", "public, max-age=60");
      if (String(filePath).endsWith(".yml")) {
        res.setHeader("Content-Type", "text/yaml; charset=utf-8");
      }
    },
  });

  if ((process.env.NODE_ENV || "").toLowerCase() === "production") {
    if (origins.includes("*")) {
      // eslint-disable-next-line no-console
      console.warn("CORS_ORIGINS is not set or is *: any website may call the API. List the addresses of your apps.");
    }
    if (!process.env.REDIS_URL?.trim()) {
      throw new Error("REDIS_URL must be set in production (login codes, limits and live updates)");
    }
    const bmdc = (process.env.BMDC_VERIFY_MODE || "format").toLowerCase();
    if (bmdc === "demo") {
      throw new Error("BMDC_VERIFY_MODE=demo is not allowed in production");
    }
    const sms = (process.env.NOTIFY_SMS_PROVIDER || "console").toLowerCase();
    const wa = (process.env.NOTIFY_WHATSAPP_PROVIDER || "console").toLowerCase();
    const email = (process.env.NOTIFY_EMAIL_PROVIDER || "console").toLowerCase();
    if (sms === "console" && wa === "console" && email === "console") {
      throw new Error("Production requires a live SMS, WhatsApp, or email notify provider");
    }
  }

  const port = Number(process.env.API_PORT || 3001);
  // Bind IPv4 explicitly — Windows Vite/Electron clients use 127.0.0.1; IPv6-only :: breaks them.
  const host = process.env.API_HOST || "0.0.0.0";
  await app.listen(port, host);
  // eslint-disable-next-line no-console
  console.log(
    `Clinical OS API listening on ${host}:${port} (${process.env.INSTANCE_ID || "api"}); update feed ${feedPublicPrefix()} → ${updateRoot}`
  );
}

bootstrap();

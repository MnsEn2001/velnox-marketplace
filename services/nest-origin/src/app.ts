import "reflect-metadata";
import { Controller, Get, Header, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";

@Controller("health")
class HealthController {
  @Get("live")
  @Header("Cache-Control", "no-store")
  live() {
    return { status: "ok", service: "velnox-nest-origin" };
  }

  @Get("ready")
  @Header("Cache-Control", "no-store")
  ready() {
    return { status: "ready", scope: "http-only", dependenciesChecked: [] };
  }
}

@Module({ controllers: [HealthController] })
class OriginModule {}

export async function createOrigin() {
  const app = await NestFactory.create<NestExpressApplication>(OriginModule, {
    logger: false,
    abortOnError: false,
  });
  app.disable("x-powered-by");
  return app;
}

export function originAddress(env: NodeJS.ProcessEnv) {
  const port = env.PORT ?? "8080";
  const host = env.HOST ?? "127.0.0.1";
  if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535) {
    throw new Error("PORT must be an integer from 1 to 65535");
  }
  if (host !== "127.0.0.1" && host !== "0.0.0.0") {
    throw new Error("HOST must be 127.0.0.1 or 0.0.0.0");
  }
  return { host, port: Number(port) };
}

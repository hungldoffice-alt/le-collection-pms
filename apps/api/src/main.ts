import 'reflect-metadata';
import './bigint';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { setupApp } from './setup-app';

async function bootstrap() {
  const app = setupApp(await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true }));
  // Sau reverse proxy (Caddy trong deploy/): lấy IP thật của khách từ X-Forwarded-For để giới hạn tần suất đặt phòng online
  if (process.env.TRUST_PROXY) app.set('trust proxy', +process.env.TRUST_PROXY || process.env.TRUST_PROXY);
  app.enableCors({ origin: process.env.WEB_ORIGIN?.split(',') ?? ['http://localhost:3000'] });
  await app.listen(+(process.env.API_PORT ?? 4000));
}
void bootstrap();

import 'reflect-metadata';
import './bigint';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { setupApp } from './setup-app';

async function bootstrap() {
  const app = setupApp(await NestFactory.create(AppModule, { rawBody: true }));
  app.enableCors({ origin: process.env.WEB_ORIGIN?.split(',') ?? ['http://localhost:3000'] });
  await app.listen(+(process.env.API_PORT ?? 4000));
}
void bootstrap();

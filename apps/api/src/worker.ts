import 'reflect-metadata';
import './demo-boot';
import './bigint';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

/**
 * Phase 52: tiến trình worker (không mở cổng HTTP): chạy tác vụ nền theo lịch và xử lý hàng đợi việc nặng (JOB_QUEUE=redis).
 * deploy/docker-compose.yml: dịch vụ "worker" dùng chung image API, lệnh node dist/worker.js; các bản sao API đặt API_ROLE=api.
 */
async function bootstrap() {
  process.env.API_ROLE ||= 'worker';
  const { AppModule } = await import('./app.module');
  const app = await NestFactory.createApplicationContext(AppModule);
  app.enableShutdownHooks();
  new Logger('Worker').log(`Worker đang chạy (hàng đợi: ${process.env.JOB_QUEUE === 'redis' ? 'Redis' : 'trong tiến trình'})`);
}
void bootstrap();

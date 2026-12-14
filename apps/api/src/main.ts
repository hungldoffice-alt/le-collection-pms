import 'reflect-metadata';
import './demo-boot';
import './bigint';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { setupApp } from './setup-app';
import { RedisIoAdapter, realtimeRedisEnabled } from './realtime/redis-io.adapter';

async function bootstrap() {
  const app = setupApp(await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true }));
  // Phase 52: nhiều bản sao API sau cân bằng tải: socket.io dùng chung qua Redis
  if (realtimeRedisEnabled()) {
    const adapter = new RedisIoAdapter(app);
    adapter.connect();
    app.useWebSocketAdapter(adapter);
  }
  // Sau reverse proxy (Caddy trong deploy/): lấy IP thật của khách từ X-Forwarded-For để giới hạn tần suất đặt phòng online
  if (process.env.TRUST_PROXY) app.set('trust proxy', +process.env.TRUST_PROXY || process.env.TRUST_PROXY);
  // Phase 79: SIGTERM khi cập nhật: chờ request đang chạy, đóng hàng đợi, tác vụ nền, kết nối CSDL rồi mới thoát
  app.enableShutdownHooks();
  app.enableCors({ origin: process.env.WEB_ORIGIN?.split(',') ?? ['http://localhost:3000'] });
  const server = await app.listen(+(process.env.API_PORT ?? 4000));
  // giữ kết nối keep-alive lâu hơn Caddy (mặc định 2 phút) để không cắt ngang request đang đi qua proxy
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
}
void bootstrap();

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { setupApp } from '../src/setup-app';

export const ADMIN_PASSWORD = 'Admin@Test2026';

/** Client HTTP tự gắn token đăng nhập */
export function client(app: INestApplication, token?: string) {
  const s = () => request(app.getHttpServer());
  const auth = <T extends request.Test>(t: T) => (token ? t.set('Authorization', `Bearer ${token}`) : t);
  return {
    get: (u: string) => auth(s().get(u)),
    post: (u: string) => auth(s().post(u)),
    patch: (u: string) => auth(s().patch(u)),
    put: (u: string) => auth(s().put(u)),
    delete: (u: string) => auth(s().delete(u)),
  };
}

export async function login(app: INestApplication, username: string, password: string) {
  const r = await request(app.getHttpServer()).post('/api/auth/login').send({ username, password }).expect(200);
  return r.body.accessToken as string;
}

export async function makeApp() {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app: INestApplication = setupApp(mod.createNestApplication({ rawBody: true }));
  await app.init();
  const prisma = app.get(PrismaService);
  const adminToken = await login(app, 'admin', ADMIN_PASSWORD);
  return { app, prisma, adminToken, http: () => client(app, adminToken), anon: () => client(app) };
}

export async function room(prisma: PrismaService, propertyId: string, number: string) {
  return prisma.room.findFirstOrThrow({ where: { propertyId, number } });
}

/**
 * Ngày trong tương lai, cách nhau để mỗi test dùng khoảng ngày riêng. Bộ đếm lưu ở file (global-setup khởi tạo)
 * vì jest tách module và process.env theo từng file test; chạy --runInBand nên đọc-ghi tuần tự là an toàn.
 */
const COUNTER = join(__dirname, '.test-day-offset');
export function window(nights = 2) {
  const offset = existsSync(COUNTER) ? +readFileSync(COUNTER, 'utf8') : 30;
  writeFileSync(COUNTER, String(offset + nights + 3));
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  const ci = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + nights);
  return { checkIn: ci, checkOut: d.toISOString().slice(0, 10) };
}

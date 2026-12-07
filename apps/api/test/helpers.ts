import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { setupApp } from '../src/setup-app';

export async function makeApp() {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app: INestApplication = setupApp(mod.createNestApplication({ rawBody: true }));
  await app.init();
  const prisma = app.get(PrismaService);
  return { app, prisma, http: () => request(app.getHttpServer()) };
}

export async function room(prisma: PrismaService, propertyId: string, number: string) {
  return prisma.room.findFirstOrThrow({ where: { propertyId, number } });
}

/** Ngày trong tương lai, cách nhau để mỗi test dùng khoảng ngày riêng. */
let offset = 30;
export function window(nights = 2) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  offset += nights + 3;
  const ci = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + nights);
  return { checkIn: ci, checkOut: d.toISOString().slice(0, 10) };
}

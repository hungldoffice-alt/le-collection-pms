import { Controller, Get, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import { Allow, Perm } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { configureShadow, flushShadow, shadowEnabled, shadowEngines, shadowStats } from './shadow-run';

/** Phase 104: ghi chênh lệch giữa bộ tính đang dùng và bộ tính mới chạy song song */
@Injectable()
export class ShadowService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ShadowRun');
  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    configureShadow({ prisma: this.prisma }, async (o) => {
      try {
        await this.prisma.shadowRunDiff.create({ data: { engine: o.engine, inputHash: o.inputHash, input: o.input as never, live: (o.live ?? null) as never, candidate: (o.candidate ?? null) as never, diffPaths: o.diffPaths, error: o.error ?? null, liveMs: o.liveMs ?? null, candMs: o.candMs ?? null } });
        this.log.warn(`${o.engine}: ${o.error ? `bộ mới lỗi: ${o.error}` : `lệch ${o.diffPaths.slice(0, 5).join(', ')}`}`);
      } catch (e) {
        this.log.warn(`Không ghi được chênh lệch: ${(e as Error).message}`);
      }
    });
  }
  async onModuleDestroy() {
    await flushShadow();
  }

  async summary(engine?: string) {
    const engines = [...new Set([...shadowEngines(), ...shadowStats.keys()])];
    const recent = await this.prisma.shadowRunDiff.findMany({ where: engine ? { engine } : {}, orderBy: { id: 'desc' }, take: 100 });
    const totals = await this.prisma.shadowRunDiff.groupBy({ by: ['engine'], _count: { _all: true }, _max: { at: true } });
    return {
      engines: engines.map((e) => ({ engine: e, registered: shadowEngines().includes(e), enabled: shadowEnabled(e), sinceStart: shadowStats.get(e) ?? null, storedDiffs: totals.find((t) => t.engine === e)?._count._all ?? 0, lastDiffAt: totals.find((t) => t.engine === e)?._max.at ?? null })),
      recent: recent.map((r) => ({ ...r, id: r.id.toString() })),
    };
  }
}

@Controller()
export class ShadowController {
  constructor(private readonly svc: ShadowService) {}

  @Allow([Role.ADMIN], 'any')
  @Perm('SYS.SHADOW')
  @Get('admin/shadow-runs')
  summary(@Query('engine') engine?: string) {
    return this.svc.summary(engine);
  }
}

@Module({ controllers: [ShadowController], providers: [ShadowService], exports: [ShadowService] })
export class ShadowModule {}

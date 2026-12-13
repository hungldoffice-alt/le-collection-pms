import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module';
import { BiController } from './bi.controller';
import { BiService } from './bi.service';
import { BriefingService } from './briefing.service';
import { BiExplorerService } from './explorer.service';

@Module({ imports: [FinanceModule], controllers: [BiController], providers: [BiService, BriefingService, BiExplorerService], exports: [BiService] })
export class BiModule {}

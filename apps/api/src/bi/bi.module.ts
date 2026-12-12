import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module';
import { BiController } from './bi.controller';
import { BiService } from './bi.service';

@Module({ imports: [FinanceModule], controllers: [BiController], providers: [BiService] })
export class BiModule {}

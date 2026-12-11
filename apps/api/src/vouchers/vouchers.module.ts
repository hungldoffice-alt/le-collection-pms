import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { VouchersController } from './vouchers.controller';
import { VouchersService } from './vouchers.service';

@Module({ imports: [FolioModule], controllers: [VouchersController], providers: [VouchersService] })
export class VouchersModule {}

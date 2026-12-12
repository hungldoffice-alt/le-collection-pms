import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { TransfersController } from './transfers.controller';
import { TransfersService } from './transfers.service';

@Module({ imports: [FolioModule], controllers: [TransfersController], providers: [TransfersService], exports: [TransfersService] })
export class TransfersModule {}

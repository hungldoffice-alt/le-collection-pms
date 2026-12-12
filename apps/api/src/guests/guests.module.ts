import { Module } from '@nestjs/common';
import { GuestsController } from './guests.controller';
import { GuestsService } from './guests.service';
import { IdRetentionService } from './id-retention';

@Module({ controllers: [GuestsController], providers: [GuestsService, IdRetentionService], exports: [GuestsService] })
export class GuestsModule {}

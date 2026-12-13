import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { GuestsController } from './guests.controller';
import { GuestsService } from './guests.service';
import { IdRetentionService } from './id-retention';
import { LostFoundController, LostFoundService } from './lost-found';

@Module({ imports: [MediaModule], controllers: [GuestsController, LostFoundController], providers: [GuestsService, IdRetentionService, LostFoundService], exports: [GuestsService] })
export class GuestsModule {}

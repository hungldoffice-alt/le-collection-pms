import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { PublicUpsellController, UpsellController } from './upsell.controller';
import { UpsellService } from './upsell.service';

@Module({ imports: [FolioModule, ReservationsModule], controllers: [UpsellController, PublicUpsellController], providers: [UpsellService], exports: [UpsellService] })
export class UpsellModule {}

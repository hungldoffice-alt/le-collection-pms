import { Module } from '@nestjs/common';
import { CommonModule } from './common/common.module';
import { FolioModule } from './folio/folio.module';
import { PrismaModule } from './prisma/prisma.module';
import { PropertiesController } from './properties/properties.controller';
import { ReservationsModule } from './reservations/reservations.module';

@Module({ imports: [PrismaModule, CommonModule, ReservationsModule, FolioModule], controllers: [PropertiesController] })
export class AppModule {}

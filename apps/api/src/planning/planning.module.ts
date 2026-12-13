import { Module } from '@nestjs/common';
import { EsgService } from './esg.service';
import { PlanningController } from './planning.controller';
import { ReorderService } from './reorder.service';

@Module({ controllers: [PlanningController], providers: [ReorderService, EsgService], exports: [ReorderService] })
export class PlanningModule {}

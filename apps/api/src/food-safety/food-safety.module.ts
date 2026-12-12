import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { FoodSafetyController } from './food-safety.controller';
import { FoodSafetyService } from './food-safety.service';

@Module({ imports: [RealtimeModule], controllers: [FoodSafetyController], providers: [FoodSafetyService] })
export class FoodSafetyModule {}

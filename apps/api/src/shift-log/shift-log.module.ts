import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { ShiftLogController } from './shift-log.controller';
import { ShiftLogService } from './shift-log.service';

@Module({ imports: [RealtimeModule], controllers: [ShiftLogController], providers: [ShiftLogService] })
export class ShiftLogModule {}

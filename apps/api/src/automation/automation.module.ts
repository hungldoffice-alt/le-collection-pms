import { Global, Module } from '@nestjs/common';
import { AutomationController } from './automation.controller';
import { AutomationService } from './automation.service';

/** Phase 124: global để đặt phòng, buồng phòng, thu tiền gọi quy tắc tự động (@Optional) sau khi commit */
@Global()
@Module({ controllers: [AutomationController], providers: [AutomationService], exports: [AutomationService] })
export class AutomationModule {}

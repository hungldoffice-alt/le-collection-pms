import { Module } from '@nestjs/common';
import { HrModule } from '../hr/hr.module';
import { PayrollController } from './payroll.controller';
import { PayrollService } from './payroll.service';

@Module({ imports: [HrModule], controllers: [PayrollController], providers: [PayrollService] })
export class PayrollModule {}

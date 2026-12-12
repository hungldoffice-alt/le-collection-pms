import { Global, Module } from '@nestjs/common';
import { FctController } from './fct.controller';
import { FctService } from './fct.service';

@Global()
@Module({ controllers: [FctController], providers: [FctService], exports: [FctService] })
export class FctModule {}

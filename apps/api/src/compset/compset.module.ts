import { Module } from '@nestjs/common';
import { CompsetController, CompsetService } from './compset';

@Module({ controllers: [CompsetController], providers: [CompsetService] })
export class CompsetModule {}

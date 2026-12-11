import { Module } from '@nestjs/common';
import { AssetsController } from './assets.controller';
import { AssetsService } from './assets.service';
import { JournalsService } from './journals.service';

@Module({ controllers: [AssetsController], providers: [AssetsService, JournalsService] })
export class AssetsModule {}

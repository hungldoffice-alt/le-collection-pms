import { Module } from '@nestjs/common';
import { FolioController } from './folio.controller';
import { FolioService } from './folio.service';
import { FolioRoutingRulesController, FolioRoutingRulesService } from './routing-rules';

@Module({ controllers: [FolioController, FolioRoutingRulesController], providers: [FolioService, FolioRoutingRulesService], exports: [FolioService] })
export class FolioModule {}

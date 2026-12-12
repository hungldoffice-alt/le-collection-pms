import { Module } from '@nestjs/common';
import { FolioModule } from '../folio/folio.module';
import { FnbController } from './fnb.controller';
import { FnbService } from './fnb.service';
import { RecipeService } from './recipe.service';
import { ShiftsService } from './shifts.service';

@Module({ imports: [FolioModule], controllers: [FnbController], providers: [FnbService, ShiftsService, RecipeService] })
export class FnbModule {}

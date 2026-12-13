import { Module } from '@nestjs/common';
import { ReputationHubService } from './hub';
import { ReputationController } from './reputation.controller';
import { ReputationService } from './reputation.service';

@Module({ controllers: [ReputationController], providers: [ReputationService, ReputationHubService], exports: [ReputationHubService] })
export class ReputationModule {}

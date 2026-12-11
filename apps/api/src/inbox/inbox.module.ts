import { Module } from '@nestjs/common';
import { InboxController } from './inbox.controller';
import { InboxService } from './inbox.service';
import { WorkspaceService } from './workspace.service';

@Module({ controllers: [InboxController], providers: [InboxService, WorkspaceService] })
export class InboxModule {}

import { Global, Module } from '@nestjs/common';
import { AnnouncementsController, SpeakerDeviceController } from './announcements.controller';
import { AnnouncementsService } from './announcements.service';
import { VoiceAnnouncer } from './voice-announcer.service';

/** Phát thông báo ra loa. Global để các nghiệp vụ (trả phòng, bếp, đặt phòng web, chuyển khoản, báo hỏng) gọi VoiceAnnouncer. */
@Global()
@Module({ controllers: [AnnouncementsController, SpeakerDeviceController], providers: [AnnouncementsService, VoiceAnnouncer], exports: [AnnouncementsService, VoiceAnnouncer] })
export class AnnouncementsModule {}

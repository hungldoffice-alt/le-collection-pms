export type SpeakerRow = {
  id: string;
  name: string;
  area: 'STAFF' | 'GUEST';
  departments: string[];
  departmentLabels: string[];
  isActive: boolean;
  online: boolean;
  lastSeenAt: string | null;
  voiceName: string | null;
  voiceOk: boolean | null;
  pairedBy: string;
  pairedAt: string;
};

export type VoiceRule = { type: string; label: string; department: string; example: string; enabled: boolean; updatedBy: string | null; updatedAt: string | null };

export type AnnouncementRow = {
  id: string;
  kind: 'MANUAL' | 'AUTO';
  autoType: string | null;
  autoLabel: string | null;
  department: string;
  departmentLabel: string;
  text: string;
  toGuestArea: boolean;
  urgent: boolean;
  repeatCount: number;
  status: 'SCHEDULED' | 'SENT' | 'CANCELLED';
  scheduledAt: string | null;
  sentAt: string | null;
  createdBy: string | null;
  createdAt: string;
  cancelledBy: string | null;
  cancelledAt: string | null;
  deliveries: { speakerId: string; speaker: string; receivedAt: string | null; playedAt: string | null }[];
  delivered: number;
  played: number;
  expected: number;
};

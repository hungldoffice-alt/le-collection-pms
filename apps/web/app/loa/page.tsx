import type { Metadata } from 'next';
import { SpeakerClient } from './speaker-client';

export const metadata: Metadata = { title: 'Loa thông báo · Le Collection' };

/** Trang cho máy làm loa thông báo (TV box, máy tính nhỏ, điện thoại cũ cắm ampli): mở cả ngày, tự nối lại khi mất mạng */
export default function SpeakerPage() {
  return <SpeakerClient />;
}

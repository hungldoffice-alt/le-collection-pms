'use client';
import { SessionList, type SessionRow } from '@/components/pms/session-list';
import { revokeUserSession } from '../../../actions';

export function UserSessions({ userId, rows, owner }: { userId: string; rows: SessionRow[]; owner: string }) {
  return <SessionList rows={rows} owner={owner} revoke={(sid, reason) => revokeUserSession(userId, sid, reason)} />;
}

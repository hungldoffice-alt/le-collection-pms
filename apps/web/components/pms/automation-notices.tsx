'use client';
import { useRealtime } from '@/lib/realtime';
import { useToast } from '@/components/pms/feedback';

type Notice = { department: string; departmentLabel?: string; message: string; urgent?: boolean };

/**
 * Phase 124: hiện thông báo của quy tắc tự động (hành động "Báo bộ phận") trên màn hình của bộ phận đó.
 * Đặt ở màn hình làm việc của bộ phận: buồng phòng (HK), bếp (FNB), yêu cầu của khách (lễ tân và mọi bộ phận).
 */
export function AutomationNotices({ propertyId, departments, ticket }: { propertyId: string; departments: string[] | 'all'; ticket: () => Promise<string | null> }) {
  const toast = useToast();
  useRealtime({
    rooms: [`property:${propertyId}`],
    ticket,
    handlers: {
      'automation.notify': (e: Notice) => {
        if (departments !== 'all' && !departments.includes(e.department)) return;
        (e.urgent ? toast.warning : toast.info)(e.message, e.departmentLabel ? `Quy tắc tự động · ${e.departmentLabel}` : 'Quy tắc tự động');
      },
    },
  });
  return null;
}

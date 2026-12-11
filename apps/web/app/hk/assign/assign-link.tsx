'use client';
import Link from 'next/link';
import { Users } from 'lucide-react';
import { useCan } from '@/components/pms/access';

/** Lối vào màn Phân công cho người có quyền HK.ASSIGN (trưởng buồng phòng, lễ tân, quản lý) */
export function AssignLink({ propertyId }: { propertyId: string }) {
  const can = useCan();
  if (!can('HK.ASSIGN', propertyId)) return null;
  return (
    <Link href={`/hk/assign?property=${propertyId}`} className="inline-flex h-11 items-center gap-1.5 rounded-md border bg-card px-3 text-sm font-medium hover:bg-muted">
      <Users className="size-4" />Phân công
    </Link>
  );
}

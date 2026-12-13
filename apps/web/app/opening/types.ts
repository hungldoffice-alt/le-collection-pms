export type Evidence = { ok: boolean; detail: string; applicable: boolean };
export type ReadinessStatus = 'OPEN' | 'DONE' | 'SIGNED_OFF' | 'NOT_APPLICABLE';
export type ReadinessRow = {
  id: string; code: string; title: string; label: string; mandatory: boolean; status: ReadinessStatus;
  dueDate: string | null; owner: string | null; evidenceNote: string | null; doneBy: string | null; doneAt: string | null;
  signedOffBy: string | null; signedOffAt: string | null; signOffNote: string | null;
  evidence: Evidence | null; applicable: boolean; blocking: boolean;
};
export type ReadinessView = { property: { id: string; name: string; kind: string; status: string }; gateOn: boolean; canEdit: boolean; canSign: boolean; ready: boolean; items: ReadinessRow[] };
export type RampStageRow = { id: string; fromDate: string; capPct: number; note: string | null; createdBy: string };
export type RampView = { guardOn: boolean; rooms: number; stages: RampStageRow[]; nights: { date: string; cap: number | null; sold: number }[] };
export type HiringFlag = 'OK' | 'AT_RISK' | 'LATE' | 'UPCOMING';
export type HiringRow = { id: string; department: string; needBy: string; targetHeadcount: number; note: string | null; hired: number; gap: number; flag: HiringFlag };
export type HiringView = { today: string; alertDays: number; rows: HiringRow[] };

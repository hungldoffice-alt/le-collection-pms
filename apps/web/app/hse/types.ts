export interface CertCell { id: string | null; status: 'VALID' | 'EXPIRING' | 'EXPIRED' | 'MISSING' | 'UNFIT'; issuedOn: string | null; expiresOn: string | null; required: boolean; result: string | null; restriction: string | null }
export interface CertRow { id: string; code: string; fullName: string; department: string; position: string; required: string[]; cells: Record<string, CertCell>; problems: string[] }
export interface CertMatrix { today: string; alertDays: number; summary: { employees: number; required: number; bad: number; expiring: number }; rows: CertRow[] }

export interface CoverageRule { id: string; role: string; minPerShift: number; windowStart: string | null; windowEnd: string | null; isActive: boolean; updatedBy: string; updatedAt: string }
export interface CoverageCellView { date: string; shiftId: string; shiftName: string; role: string; required: number; covered: number; rostered: number; names: string[] }
export interface DrillStatus { kind: string; label: string; lastOn: string | null; state: 'OK' | 'DUE_SOON' | 'OVERDUE' | 'NEVER'; dueOn: string | null }
export interface CoverageBoard {
  today: string; from: string; days: number; rules: CoverageRule[]; cells: CoverageCellView[]; gaps: number; drills: DrillStatus[];
  people: { id: string; role: string; code: string; fullName: string; department: string; certificateNo: string | null; expiresOn: string | null }[];
  recentDrills: { id: string; kind: string; heldOn: string; durationMin: number; participants: number; scenario: string; findings: string | null; authorityPresent: boolean; createdBy: string }[];
}

export interface SdsRow {
  id: string; name: string; supplier: string | null; casNumbers: string | null; hazards: string[]; areas: string[]; ppe: string[]; sdsRef: string; revisionDate: string; firstAid: string | null; storage: string | null;
  withdrawnAt: string | null; withdrawReason: string | null; stockItem: { code: string; name: string } | null; review: { due: boolean; dueOn: string }; propertyId: string | null;
}
export interface PpeItem { type: string; label: string; lastOn: string | null; state: 'OK' | 'DUE_SOON' | 'OVERDUE' | 'NEVER'; dueOn: string | null }
export interface PpeRow { id: string; code: string; fullName: string; department: string; items: PpeItem[]; missing: number }
export interface ChemBoard { today: string; reviewMonths: number; sheets: SdsRow[]; ppe: PpeRow[]; unlisted: { id: string; code: string; name: string; qty: string }[]; summary: { sheets: number; reviewDue: number; ppeMissing: number; unlisted: number } }

export interface IncidentListRow { id: string; code: string; kind: string; severity: string | null; occurredAt: string; location: string; status: string; injuredCount?: number; daysLost?: number; actions: number; openActions: number; overdue: number }
export interface IncidentList { canManage: boolean; rows: IncidentListRow[] }
export interface IncidentAction { id: string; kind: string; description: string; owner: string; dueDate: string; status: 'OPEN' | 'DONE' | 'VERIFIED'; doneBy: string | null; doneAt: string | null; doneNote: string | null; verifiedBy: string | null; verifiedAt: string | null }
export interface IncidentView {
  id: string; code: string; propertyId: string; kind: string; severity: string | null; occurredAt: string; location: string; department: string | null; description: string; immediateAction: string | null;
  status: string; reportedAt: string; reportedBy: string | null; anonymous: boolean;
  injured?: string[]; injuredEmployeeIds?: string[]; injuredCount?: number; daysLost?: number; rootCause?: string | null; rootCauseCategory?: string | null; investigatedBy?: string | null; investigatedAt?: string | null;
  noActionReason?: string | null; closedBy?: string | null; closedAt?: string | null; closeNote?: string | null;
  duties?: { item: string; label: string; doneAt: string | null; by: string | null; note: string | null }[]; actions?: IncidentAction[]; blockers?: string[];
}
export interface IncidentReport {
  period: { from: string; to: string; dueOn: string }; hoursWorked: number; lti: number; ltifr: number | null; byKind: Record<string, number>; bySeverity: Record<string, number>; injured: number; daysLost: number;
  rows: { code: string; occurredAt: string; kind: string; severity: string | null; injuredCount: number; daysLost: number; location: string; rootCauseCategory: string | null; status: string }[];
}
export interface Person { id: string; code: string; fullName: string; department: string }

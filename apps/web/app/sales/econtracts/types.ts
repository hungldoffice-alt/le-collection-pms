export interface EContractRow {
  id: string;
  contractNo: string;
  kind: 'AGENCY_RATE' | 'CORPORATE_CREDIT' | 'VENDOR';
  kindLabel: string;
  propertyId: string;
  title: string;
  creditLimit: string | null;
  paymentTermDays: number | null;
  effectiveFrom: string;
  effectiveTo: string;
  state: 'DRAFT' | 'PENDING_COUNTERPARTY_SIGN' | 'PENDING_INTERNAL_CA_SIGN' | 'FULLY_SIGNED' | 'EXPIRED' | 'VOID';
  stateLabel: string;
  caProvider: string | null;
  caProviderLabel: string | null;
  counterparty: string | null;
  counterpartySignerName: string | null;
  internalSignerName: string | null;
  draftSha256: string | null;
  counterpartySha256: string | null;
  counterpartySignatures: number | null;
  counterpartySignedAt: string | null;
  internalSha256: string | null;
  internalSignatures: number | null;
  internalSignedAt: string | null;
  fullySignedAt: string | null;
  creditAppliedAt: string | null;
  voidReason: string | null;
  note: string | null;
  inForce: boolean;
  daysLeft: number | null;
  expiringSoon: boolean;
  salesContract: { id: string; code: string; isActive: boolean } | null;
}
export interface EContractList {
  rows: EContractRow[];
  summary: { draft: number; waitingCounterparty: number; waitingInternal: number; signed: number; expiringSoon: number; expired: number };
  guard: boolean;
  warnDays: number;
  pendingSalesContracts: { id: string; code: string; propertyId: string; agentId: string; validFrom: string; validTo: string; agent: { name: string }; eContracts: { id: string; state: string; contractNo: string }[] }[];
}
export interface Agent { id: string; code: string; name: string; kind: string; isActive: boolean }
export interface Supplier { id: string; code: string; name: string }
export interface ContractLite { id: string; code: string; agentId: string; isActive: boolean }

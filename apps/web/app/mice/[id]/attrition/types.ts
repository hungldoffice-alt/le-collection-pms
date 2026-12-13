export interface AttritionReview {
  id: string;
  milestone: string;
  reviewDate: string;
  contractedRoomNights: number;
  guaranteedRoomNights: number;
  pickedRoomNights: number;
  shortfallRoomNights: number;
  penaltyRate: string;
  roomPenaltyTotal: string;
  roomCharged: string;
  cateringGuaranteed: string;
  cateringActual: string;
  cateringShortfall: string;
  cateringCharged: string;
  outstandingRooms: number;
  releasesBlock: boolean;
  note: string | null;
  actor: string;
  createdAt: string;
}
export interface AttritionTerms {
  contractedRoomNights: number;
  allowableBp: number;
  minCatering: string;
  cateringAllowableBp: number;
  penaltyRate: string;
  milestoneDays: number[];
  contractRef: string | null;
  note: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  createdBy: string;
}
export interface AttritionView {
  event: { id: string; code: string; name: string; status: string; propertyId: string; startDate: string; endDate: string; blockCutoff: string | null; hasFolio: boolean };
  businessDate: string;
  terms: AttritionTerms | null;
  defaults: { contractedRoomNights: number; penaltyRate: string; allowableBp: number; milestoneDays: number[] };
  current: { picked: number; cateringActual: string; outstanding: number; blockNights: number };
  projection: { guaranteedRoomNights: number; shortfallRoomNights: number; roomPenaltyTotal: string; roomDelta: string; cateringGuaranteed: string; cateringShortfall: string; cateringDelta: string } | null;
  schedule: { code: string; date: string; label: string; due: boolean; review: AttritionReview | null }[];
  reviews: AttritionReview[];
  charged: { room: string; catering: string };
  locked: boolean;
}

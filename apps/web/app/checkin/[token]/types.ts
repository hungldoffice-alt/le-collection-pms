export type PrearrivalView = {
  closed: null | 'CLOSED' | 'CHECKED_IN';
  language: 'vi' | 'en';
  property: { id: string; name: string };
  reservation: { code: string; checkIn: string; checkOut: string; adults: number; children: number; roomTypes: string[]; eta: string | null; arrivalFlight: string | null; pickup: boolean };
  guestName: string;
  occupants: { fullName: string; nationality: string | null; hasId: boolean }[];
  occupantsLocked: boolean;
  submittedAt: string | null;
  spa: { id: string; name: string; durationMin: number; price: string; category: string; place: string }[];
  spaRequests: { serviceId: string; name: string; date: string; time: string }[];
  note: string | null;
  upgradeUrl: string | null;
  pickupOffered: boolean;
};

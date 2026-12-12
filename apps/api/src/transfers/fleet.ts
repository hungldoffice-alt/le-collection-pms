import { BadRequestException, ConflictException } from '@nestjs/common';
import { VehicleTripPurpose } from '@lc/db';
import { checkTrip } from '@lc/shared';
import type { AuditService } from '../common/audit.service';
import type { Tx } from '../prisma/prisma.service';

const num = (v: string | undefined, d: number) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);

/** Phase 114: ngưỡng kiểm công tơ mét, tuyến chuẩn, nhiên liệu */
export const fleetConfig = () => ({
  routeTolerancePct: num(process.env.FLEET_ROUTE_TOLERANCE_PCT, 15),
  gapToleranceKm: num(process.env.FLEET_ODOMETER_GAP_KM, 5),
  maxTripKm: Math.max(1, num(process.env.FLEET_MAX_TRIP_KM, 400)),
  fuelVariancePct: num(process.env.FLEET_FUEL_VARIANCE_PCT, 12),
});

export interface TripInput {
  vehicleId: string;
  purpose: VehicleTripPurpose;
  transferJobId?: string | null;
  routeId?: string | null;
  /** chuyến đưa đón không chọn tuyến: khớp tuyến có mã = nơi đón (AIRPORT, PIER) */
  routeCode?: string | null;
  stops?: string | null;
  driverName?: string | null;
  startedAt: Date;
  odometerStart: number;
  odometerEnd: number;
  note?: string | null;
}

/**
 * Ghi một chuyến xe trong giao dịch của nghiệp vụ. Khoá dòng xe để hai chuyến cùng lúc không chen công tơ.
 * Công tơ đầu không được nhỏ hơn công tơ cuối của chuyến gần nhất còn hiệu lực; lớn hơn quá ngưỡng thì ghi km không có chuyến.
 */
export async function recordTripTx(tx: Tx, input: TripInput, actor: string, audit: Pick<AuditService, 'log'>) {
  const [v] = await tx.$queryRaw<{ id: string; property_id: string; code: string; is_active: boolean }[]>`SELECT id::text, property_id, code, is_active FROM vehicles WHERE id = ${input.vehicleId}::uuid FOR UPDATE`;
  if (!v) throw new BadRequestException('Không có xe');
  const route = input.routeId
    ? await tx.fleetRoute.findUnique({ where: { id: input.routeId } })
    : input.routeCode
      ? await tx.fleetRoute.findUnique({ where: { propertyId_code: { propertyId: v.property_id, code: input.routeCode } } })
      : null;
  if (input.routeId && (!route || route.propertyId !== v.property_id || !route.isActive)) throw new BadRequestException('Tuyến không thuộc cơ sở của xe hoặc đã ngừng');
  const last = await tx.vehicleTrip.findFirst({ where: { vehicleId: v.id, voidedAt: null }, orderBy: { odometerEnd: 'desc' }, select: { odometerEnd: true } });
  const cfg = fleetConfig();
  const expectedKm = route?.isActive ? Number(route.expectedKm) : null;
  const c = checkTrip({ lastEnd: last?.odometerEnd ?? null, start: input.odometerStart, end: input.odometerEnd, expectedKm, routeTolerancePct: cfg.routeTolerancePct, gapToleranceKm: cfg.gapToleranceKm, maxTripKm: cfg.maxTripKm });
  if (!c.ok) throw new ConflictException({ statusCode: 409, code: c.code, message: c.message });
  const trip = await tx.vehicleTrip.create({
    data: {
      propertyId: v.property_id, vehicleId: v.id, purpose: input.purpose, transferJobId: input.transferJobId ?? null, routeId: route?.isActive ? route.id : null, stops: input.stops?.trim() || null, driverName: input.driverName?.trim() || null,
      startedAt: input.startedAt, odometerStart: input.odometerStart, odometerEnd: input.odometerEnd, distanceKm: c.distanceKm, expectedKm: route?.isActive ? route.expectedKm : null,
      overBaseline: c.overBaseline, gapKm: c.gapKm, note: input.note?.trim() || null, createdBy: actor,
    },
  });
  await audit.log(tx, { actor, propertyId: v.property_id, action: 'fleet.trip', entity: 'vehicle_trip', entityId: trip.id, after: { vehicle: v.code, purpose: input.purpose, km: c.distanceKm, expectedKm, overPct: c.overPct, gapKm: c.gapKm, transferJobId: input.transferJobId ?? null } });
  return { trip, check: c };
}

SET lock_timeout = '3s';
-- Loại điểm bán "Quán cà phê" (vd K Coffee tại Le Harmony Spa)
ALTER TYPE "OutletKind" ADD VALUE IF NOT EXISTS 'CAFE';

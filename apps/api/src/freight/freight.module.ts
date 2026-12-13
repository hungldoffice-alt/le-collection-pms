import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { FreightClaimController, FreightClaimService } from './claims';
import { PackagingController, PackagingService } from './packaging';
import { FreightShipmentController, FreightShipmentService } from './shipments';
import { FreightTransitController, FreightTransitService } from './transit';

/** Phase 173–176: lô hàng ghép từ đất liền ra đảo, hàng đi đường (TK 151), dỡ hàng + phiếu đòi tiền, vỏ bao bì ký quỹ */
@Module({
  imports: [InventoryModule],
  controllers: [FreightShipmentController, FreightTransitController, FreightClaimController, PackagingController],
  providers: [FreightShipmentService, FreightTransitService, FreightClaimService, PackagingService],
})
export class FreightModule {}

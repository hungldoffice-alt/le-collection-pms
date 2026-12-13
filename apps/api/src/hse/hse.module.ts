import { Module } from '@nestjs/common';
import { HseCertController, HseCertService } from './certificates';
import { ChemicalController, ChemicalService } from './chemicals';
import { SafetyIncidentController, SafetyIncidentService } from './incidents';
import { SafetyCoverageController, SafetyCoverageService } from './safety-coverage';

/** Phase 169–172: an toàn, vệ sinh lao động (giấy sức khoẻ, người trực an toàn, hoá chất + đồ bảo hộ, sổ tai nạn) */
@Module({
  controllers: [HseCertController, SafetyCoverageController, ChemicalController, SafetyIncidentController],
  providers: [HseCertService, SafetyCoverageService, ChemicalService, SafetyIncidentService],
})
export class HseModule {}

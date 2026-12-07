import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { PaymentDto, PostChargeDto, RebateDto } from './dto';
import { FolioService } from './folio.service';

@Controller()
export class FolioController {
  constructor(private readonly folio: FolioService) {}

  @Get('folios/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.folio.get(id);
  }

  @Post('folios/:id/charges')
  charge(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PostChargeDto) {
    return this.folio.postCharge(id, dto);
  }

  @Post('folios/:id/payments')
  pay(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PaymentDto) {
    return this.folio.pay(id, dto);
  }

  @Post('folio-lines/:id/rebate')
  rebate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RebateDto) {
    return this.folio.rebate(id, dto.reason, dto.amount);
  }
}

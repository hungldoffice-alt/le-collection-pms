import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { RecipeDto } from './dto';

/** Phase 44: định mức nguyên liệu cho món ăn, dùng để tính food cost lý thuyết */
@Injectable()
export class RecipeService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async get(menuItemId: string) {
    const mi = await this.prisma.fnbMenuItem.findUnique({ where: { id: menuItemId }, select: { id: true, name: true, price: true } });
    if (!mi) throw new NotFoundException('Không tìm thấy món');
    const lines = await this.prisma.menuRecipeLine.findMany({
      where: { menuItemId },
      include: { item: { select: { id: true, code: true, name: true, unit: true, perishable: true } } },
      orderBy: { item: { code: 'asc' } },
    });
    return { menuItem: mi, lines: lines.map((l) => ({ itemId: l.itemId, code: l.item.code, name: l.item.name, unit: l.item.unit, perishable: l.item.perishable, qty: l.qty.toString(), updatedBy: l.updatedBy, updatedAt: l.updatedAt })) };
  }

  async put(menuItemId: string, dto: RecipeDto, u: AuthUser) {
    const ids = dto.lines.map((l) => l.itemId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Một nguyên liệu chỉ được khai báo một lần');
    if (dto.lines.some((l) => new Prisma.Decimal(l.qty).lte(0))) throw new BadRequestException('Định lượng phải lớn hơn 0');
    return this.prisma.$transaction(async (tx) => {
      const mi = await tx.fnbMenuItem.findUnique({ where: { id: menuItemId }, include: { outlet: { select: { propertyId: true } } } });
      if (!mi) throw new NotFoundException('Không tìm thấy món');
      if (ids.length) {
        const found = await tx.stockItem.count({ where: { id: { in: ids }, isActive: true } });
        if (found !== ids.length) throw new BadRequestException('Có nguyên liệu không tồn tại hoặc đã ngừng dùng');
      }
      const before = await tx.menuRecipeLine.findMany({ where: { menuItemId }, select: { itemId: true, qty: true } });
      await tx.menuRecipeLine.deleteMany({ where: { menuItemId } });
      if (dto.lines.length) {
        await tx.menuRecipeLine.createMany({ data: dto.lines.map((l) => ({ menuItemId, itemId: l.itemId, qty: new Prisma.Decimal(l.qty), updatedBy: u.username })) });
      }
      await this.audit.log(tx, {
        actor: u.username, propertyId: mi.outlet.propertyId, action: 'fnb.recipe.update', entity: 'fnb_menu_item', entityId: menuItemId,
        before: before.map((b) => ({ itemId: b.itemId, qty: b.qty.toString() })), after: dto.lines,
      });
      return { ok: true, lines: dto.lines.length };
    });
  }
}

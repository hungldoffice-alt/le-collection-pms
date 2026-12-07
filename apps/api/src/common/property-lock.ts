import { NotFoundException } from '@nestjs/common';
import { Tx } from '../prisma/prisma.service';

/**
 * Mọi thao tác ghi tiền hoặc đổi trạng thái lưu trú khoá CHIA SẺ dòng cơ sở trước khi đọc ngày kinh doanh.
 * Night Audit khoá ĐỘC QUYỀN cùng dòng này, nên thao tác nào đến trong lúc chốt sổ sẽ chờ, rồi ghi vào ngày mới.
 * Gọi đầu transaction, trước khi khoá phòng, để thứ tự khoá luôn là cơ sở → phòng.
 */
export async function lockPropertyShared(tx: Tx, propertyId: string) {
  await tx.$queryRaw`SELECT id FROM properties WHERE id = ${propertyId} FOR SHARE`;
  const p = await tx.property.findUnique({ where: { id: propertyId } });
  if (!p) throw new NotFoundException('Không có cơ sở ' + propertyId);
  return p;
}

export async function lockPropertyExclusive(tx: Tx, propertyId: string) {
  await tx.$queryRaw`SELECT id FROM properties WHERE id = ${propertyId} FOR UPDATE`;
  const p = await tx.property.findUnique({ where: { id: propertyId } });
  if (!p) throw new NotFoundException('Không có cơ sở ' + propertyId);
  return p;
}

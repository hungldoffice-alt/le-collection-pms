import type { Tx } from '../prisma/prisma.service';

const ANON = '[đã ẩn danh]';

/**
 * Ẩn danh dữ liệu hộp thư khách và mã mời quay lại khi khách yêu cầu xoá (Luật BVDLCN): gọi từ PrivacyService.
 * Tách riêng, không kéo GuestInboxService (tránh vòng import compliance → omnichannel → booking → …).
 */
export async function anonymizeOmnichannelTx(tx: Tx, guestId: string) {
  const convos = await tx.guestConversation.findMany({ where: { guestId }, select: { id: true } });
  const ids = convos.map((c) => c.id);
  if (ids.length) {
    await tx.guestConversationMessage.updateMany({ where: { conversationId: { in: ids }, body: { not: ANON } }, data: { body: ANON } });
    for (const id of ids) await tx.guestConversation.update({ where: { id }, data: { externalId: `anon:${id}`, displayName: null, phoneE164: null, email: null, status: 'CLOSED', unread: 0 } });
  }
  await tx.winbackOffer.updateMany({ where: { guestId, status: 'ISSUED' }, data: { status: 'VOID' } });
  return ids.length;
}

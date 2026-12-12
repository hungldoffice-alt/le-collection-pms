import { redactDeep } from '@lc/shared';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@lc/db';
import { Tx } from '../prisma/prisma.service';
import { currentActorType } from './request-context';

/** Ghi nhật ký thao tác. Gọi bên trong transaction nghiệp vụ để nhật ký và dữ liệu cùng thành công hoặc cùng huỷ. */
@Injectable()
export class AuditService {
  async log(
    tx: Tx,
    e: { actor?: string; propertyId?: string; action: string; entity: string; entityId?: string; before?: unknown; after?: unknown; sensitive?: boolean },
  ) {
    // Phase 62: nhật ký không bao giờ chứa số thẻ / CVV, kể cả khi dữ liệu nguồn lọt qua
    const json = (v: unknown) => (v === undefined ? undefined : (redactDeep(JSON.parse(JSON.stringify(v))).value as Prisma.InputJsonValue));
    await tx.auditLog.create({
      data: { actor: e.actor, propertyId: e.propertyId, action: e.action, entity: e.entity, entityId: e.entityId, before: json(e.before), after: json(e.after), sensitive: e.sensitive ?? false, actorType: currentActorType() },
    });
  }
}

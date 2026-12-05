import { Request } from 'express';
import logger from 'jet-logger';

import { AuthUser } from '@src/common/utils/http';
import AuditLogModel from '@src/models/AuditLog.model';

/**
 * Record an admin or sensitive action. Never throws: a failed audit write is
 * logged but does not break the request.
 */
export async function audit(
  req: Request,
  action: string,
  target?: { type: string; id?: string },
  details?: Record<string, unknown>,
): Promise<void> {
  const user = (req as Request & { user?: AuthUser }).user;
  try {
    await AuditLogModel.create({
      actorId: user?.id ?? null,
      actorRole: user?.role,
      action,
      targetType: target?.type,
      targetId: target?.id,
      details,
      ip: req.ip,
    });
  } catch (err) {
    logger.err(err, true);
  }
}

export default { audit } as const;

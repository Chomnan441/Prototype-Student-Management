import type { AuditFields } from "../../types";

export function newAudit(actorId: string, at = new Date().toISOString()): AuditFields {
  return {
    createdAt: at,
    createdBy: actorId,
    updatedAt: at,
    updatedBy: actorId,
    deletedAt: null,
    deletedBy: null,
  };
}

export function touchAudit(fields: AuditFields, actorId: string, at = new Date().toISOString()): AuditFields {
  return { ...fields, updatedAt: at, updatedBy: actorId };
}

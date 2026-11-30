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

export function touchAudit(actorId: string, at = new Date().toISOString()): Pick<AuditFields, "updatedAt" | "updatedBy"> {
  return { updatedAt: at, updatedBy: actorId };
}

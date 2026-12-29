import { AdSetHierarchyIncompleteError } from "./adset-sync";

export type RecoveryStage = "RECOVERY_LIMIT" | "RECOVERY_SNAPSHOT" | "INSIGHT_IDENTITY" | "ADSET_LOOKUP" | "ADSET_IDENTITY" | "PARENT_LOOKUP" | "PARENT_IDENTITY" | "PARENT_METADATA" | "PARENT_OWNERSHIP" | "WL_OWNERSHIP" | "PARENT_PERSISTENCE" | "ADSET_PERSISTENCE";

// Persist only fixed stage names, safe identities and numeric API codes. Never
// copy provider/database messages, URLs, tokens or SQL into progress errors.
export class MetaHierarchyRecoveryError extends AdSetHierarchyIncompleteError {
  constructor(stage: RecoveryStage, adSetId: string, campaignId: string, error?: unknown) {
    super(/^[A-Za-z0-9_-]{1,100}$/.test(adSetId) ? adSetId : "tidak-valid");
    const safeParent = /^[A-Za-z0-9_-]{1,100}$/.test(campaignId) ? campaignId : "tidak valid";
    const code = (error as { code?: unknown } | null)?.code;
    const subcode = (error as { subcode?: unknown } | null)?.subcode;
    this.name = "MetaHierarchyRecoveryError";
    this.message += ` Recovery ${stage}; parent ${safeParent}${Number.isSafeInteger(code) ? `; kode ${code}` : ""}${Number.isSafeInteger(subcode) ? `; subcode ${subcode}` : ""}.`;
  }
}

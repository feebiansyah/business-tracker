import type { Prisma } from "@/lib/generated/prisma/client";
import { MetaApiError, MetaSyncPauseError, type MetaGraphClient, type MetaSyncReadOptions } from "@/lib/meta/client";
import type { MetaAdSet, MetaCampaign, MetaAdSetInsight } from "@/lib/meta/types";
import { persistAdSetMetadata, planAdSetHistory, readAdSetScope } from "./adset-sync";
import { campaignSyncMetadata, type SyncCursor } from "./meta-sync-work";
import { upsertCampaignMetadata } from "./persistence";
import { MetaHierarchyRecoveryError, type RecoveryStage } from "./meta-hierarchy-recovery";

type Identity = { id: string; campaignId: string; historySince: string };
type Node<T> = T & { account_id?: string };
export type RecoveryBudget = { rounds: number; requests: number; identities: Identity[] };
export type RecoveryJob = {
  identities: Identity[]; offset: number; stage: "ADSETS" | "PARENTS" | "PERSIST" | "REPLAN";
  attempts: number; adSets?: Node<MetaAdSet>[]; parents?: Node<MetaCampaign>[];
};
const BATCH_SIZE = 10, MAX_IDENTITIES = 100, MAX_ROUNDS = 10, MAX_REQUESTS = 40, MAX_ATTEMPTS = 3;
const failure = (ref: Identity, stage: RecoveryStage, error?: unknown) => new MetaHierarchyRecoveryError(stage, ref.id, ref.campaignId, error);

// The failed provider page is never written or covered. Its old snapshot stays
// immutable until every recovered identity is validated against a fresh DB read.
export function beginHierarchyRecovery(cursor: SyncCursor, rows: MetaAdSetInsight[], range: { since: string; until: string }): SyncCursor {
  const known = new Set(cursor.adSetHistory!.adSets.map(row => row.metaAdSetId));
  const refs = new Map<string, Identity>();
  const budget = cursor.recoveryBudget ?? { rounds: 0, requests: 0, identities: [] };
  for (const row of rows) {
    if (known.has(row.adset_id)) continue;
    const ref = { id: row.adset_id, campaignId: row.campaign_id, historySince: range.since };
    if (typeof ref.id !== "string" || typeof ref.campaignId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(ref.id) || !/^[A-Za-z0-9_-]{1,100}$/.test(ref.campaignId) || (refs.has(ref.id) && refs.get(ref.id)!.campaignId !== ref.campaignId) || !/^\d{4}-\d{2}-\d{2}$/.test(row.date_start) || !Number.isFinite(Date.parse(row.date_start)) || new Date(row.date_start).toISOString().slice(0, 10) !== row.date_start || row.date_start < range.since || row.date_start > range.until || row.date_stop !== row.date_start) throw failure(ref, "INSIGHT_IDENTITY");
    if (budget.identities.some(old => old.id === ref.id)) throw failure(ref, "RECOVERY_SNAPSHOT");
    refs.set(ref.id, ref);
  }
  const identities = [...refs.values()];
  if (!identities.length) throw new Error("Recovery tanpa identitas.");
  if (budget.rounds >= MAX_ROUNDS || budget.identities.length + identities.length > MAX_IDENTITIES) throw failure(identities[0], "RECOVERY_LIMIT");
  return { ...cursor, recoveryBudget: { ...budget, rounds: budget.rounds + 1, identities: [...budget.identities, ...identities] }, recovery: { identities, offset: 0, stage: "ADSETS", attempts: 0 } };
}

// One bounded HTTP batch OR one DB-only persistence/replan unit per lease.
export async function recoverHierarchyUnit(input: {
  cursor: SyncCursor; wlId: number; shopeeAccountId: number; accountId: string; targetDate: string;
  client: MetaGraphClient; options: MetaSyncReadOptions;
  transaction: <T>(body: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<T>;
  save: (tx: Prisma.TransactionClient, cursor: SyncCursor) => Promise<void>;
}) {
  const { cursor, wlId, shopeeAccountId, accountId, targetDate, client, options, transaction, save } = input;
  const job = cursor.recovery!, budget = cursor.recoveryBudget!;
  let nextBudget = budget;
  const batch = job.identities.slice(job.offset, job.offset + BATCH_SIZE);
  const ref = batch[0] ?? job.identities[0];
  const owned = async (tx: Prisma.TransactionClient) => {
    if (!await tx.metaAccount.findFirst({ where: { id: wlId, shopeeAccountId, accountId }, select: { id: true } })) throw failure(ref, "WL_OWNERSHIP");
  };
  const publish = (next: SyncCursor) => transaction(async tx => { await owned(tx); await save(tx, next); });
  const fetchNodes = async <T>(kind: "adSets" | "campaigns", ids: string[]): Promise<Node<T>[]> => {
    if (job.attempts >= MAX_ATTEMPTS || budget.requests >= MAX_REQUESTS) throw failure(ref, "RECOVERY_LIMIT");
    // Reserve before HTTP so aborts, rate pauses and process restarts consume a
    // durable attempt. DB retry never repeats a provider request.
    const reserved = { ...cursor, recoveryBudget: { ...budget, requests: budget.requests + 1 }, recovery: { ...job, attempts: job.attempts + 1 } };
    await publish(reserved);
    let nodes: Record<string, unknown>;
    try { nodes = await client.getSyncMetadataBatch(kind, ids, options); }
    catch (error) {
      if (error instanceof MetaSyncPauseError || error instanceof MetaApiError && [4, 17, 32, 613].includes(error.code ?? -1)) throw error;
      throw failure(ref, kind === "adSets" ? "ADSET_LOOKUP" : "PARENT_LOOKUP", error);
    }
    const result = ids.map(id => {
      const nodeRef = kind === "adSets" ? batch.find(row => row.id === id)! : batch.find(row => row.campaignId === id)!;
      const node = nodes[id] as Node<T> & { error?: { code?: number; error_subcode?: number } } | undefined;
      if (node?.error) {
        const error = new MetaApiError("Pembacaan metadata ditolak.", node.error.code, node.error.error_subcode);
        if ([4, 17, 32, 613].includes(error.code ?? -1)) throw error;
        throw failure(nodeRef, kind === "adSets" ? "ADSET_LOOKUP" : "PARENT_LOOKUP", error);
      }
      if (!node || typeof node !== "object") throw failure(nodeRef, kind === "adSets" ? "ADSET_IDENTITY" : "PARENT_IDENTITY");
      return node;
    });
    // Carry the committed reservation into the next cursor publication.
    nextBudget = reserved.recoveryBudget;
    return result;
  };
  if (job.stage === "ADSETS") {
    const adSets = await fetchNodes<MetaAdSet>("adSets", batch.map(row => row.id));
    adSets.forEach((node, i) => {
      if (node.id !== batch[i].id || node.campaign_id !== batch[i].campaignId || node.account_id !== accountId.replace(/^act_/, "")) throw failure(batch[i], "ADSET_IDENTITY");
    });
    await publish({ ...cursor, recoveryBudget: nextBudget, recovery: { ...job, stage: "PARENTS", attempts: 0, adSets } });
  } else if (job.stage === "PARENTS") {
    const parentIds = [...new Set(batch.map(row => row.campaignId))];
    const missing = await transaction(async tx => {
      await owned(tx);
      const parents = await tx.campaign.findMany({ where: { metaCampaignId: { in: parentIds } }, select: { id: true, metaCampaignId: true, metaAccountId: true } });
      if (parents.some(row => row.metaAccountId !== wlId)) throw failure(ref, "PARENT_OWNERSHIP");
      return parentIds.filter(id => !parents.some(row => row.metaCampaignId === id));
    });
    const parents = missing.length ? await fetchNodes<MetaCampaign>("campaigns", missing) : [];
    parents.forEach((node, i) => {
      if (node.id !== missing[i] || node.account_id !== accountId.replace(/^act_/, "")) throw failure(ref, "PARENT_IDENTITY");
      if (typeof node.name !== "string" || !node.name.trim() || (node.start_time !== undefined && (typeof node.start_time !== "string" || !Number.isFinite(Date.parse(node.start_time)))) || [node.daily_budget, node.lifetime_budget].some(value => value !== undefined && (typeof value !== "string" || !/^\d+(\.\d+)?$/.test(value) || Number(value) >= 1e16))) throw failure(ref, "PARENT_METADATA");
    });
    await publish({ ...cursor, recoveryBudget: nextBudget, recovery: { ...job, stage: "PERSIST", attempts: 0, parents } });
  } else if (job.stage === "PERSIST") {
    await transaction(async tx => {
      await owned(tx);
      const parents = await tx.campaign.findMany({ where: { metaCampaignId: { in: [...new Set(batch.map(row => row.campaignId))] } }, select: { id: true, metaCampaignId: true, metaAccountId: true } });
      if (parents.some(row => row.metaAccountId !== wlId)) throw failure(ref, "PARENT_OWNERSHIP");
      const map = new Map(parents.map(row => [row.metaCampaignId, row.id]));
      for (const parentId of new Set(batch.map(row => row.campaignId))) {
        if (map.has(parentId)) continue;
        const metadata = job.parents?.find(row => row.id === parentId);
        if (!metadata) throw failure(ref, "PARENT_LOOKUP");
        let parent;
        try { parent = await upsertCampaignMetadata(campaignSyncMetadata(metadata, [], wlId), tx, { createOnly: true }); }
        catch (error) { if ((error as { code?: string }).code === "P2034") throw error; throw failure(ref, "PARENT_PERSISTENCE"); }
        if (parent.metaAccountId !== wlId) throw failure(ref, "PARENT_OWNERSHIP");
        map.set(parentId, parent.id);
      }
      try { await persistAdSetMetadata(tx, job.adSets!, map, new Date()); }
      catch (error) { if ((error as { code?: string }).code === "P2034") throw error; throw failure(ref, "ADSET_PERSISTENCE"); }
      const offset = job.offset + batch.length;
      await save(tx, { ...cursor, recovery: { identities: job.identities, offset, stage: offset < job.identities.length ? "ADSETS" : "REPLAN", attempts: 0 } });
    });
  } else {
    await transaction(async tx => {
      await owned(tx);
      const scope = await readAdSetScope(tx, wlId);
      for (const old of cursor.adSetHistory!.adSets) {
        if (!scope.some(row => row.id === old.id && row.metaAdSetId === old.metaAdSetId && row.metaCampaignId === old.metaCampaignId)) throw failure(ref, "RECOVERY_SNAPSHOT");
      }
      for (const expected of budget.identities) {
        if (!scope.some(row => row.metaAdSetId === expected.id && row.metaCampaignId === expected.campaignId)) throw failure(expected, "RECOVERY_SNAPSHOT");
        if (typeof expected.historySince !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(expected.historySince) || !Number.isFinite(Date.parse(expected.historySince)) || new Date(expected.historySince).toISOString().slice(0, 10) !== expected.historySince || expected.historySince > targetDate) throw failure(expected, "RECOVERY_SNAPSHOT");
      }
      // Replay the whole interrupted query range for recovered IDs. Metadata
      // dates/checkpoints cannot prove that already observed earlier history is
      // covered. Keep real metadata and the validated snapshot unchanged.
      const planningScope = scope.map(row => {
        const evidence = budget.identities.find(ref => ref.id === row.metaAdSetId);
        if (!evidence || !row.startDate) return row; // Missing metadata dates stay incomplete.
        return { ...row, startDate: row.startDate < evidence.historySince ? row.startDate : evidence.historySince, historySyncedThrough: null };
      });
      const plan = planAdSetHistory(planningScope, targetDate, !!cursor.inactive);
      await save(tx, { inactive: cursor.inactive, recoveryBudget: budget, adSetHistory: { ...plan, adSets: scope }, rangeIndex: 0 });
    });
  }
}

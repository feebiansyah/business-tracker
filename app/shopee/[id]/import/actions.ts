"use server";
import { revalidatePath } from "next/cache";
import { Prisma } from "../../../../lib/generated/prisma/client";
import { prisma } from "../../../../lib/prisma";
import { publicImportMessage } from "../../../../lib/shopee-import/errors";
import { MAX_COMMISSION_CSV_BYTES, MAX_CLICK_CSV_BYTES } from "../../../../lib/shopee-import/constants";
import { buildShopeeCommissionPreview } from "../../../../lib/shopee-import/preview";
import { importShopeeCommissions,validatePreviewConfirmation } from "../../../../lib/shopee-import/importer";
import { loadShopeeCampaignCandidates } from "../../../../lib/shopee-import/campaign-repository";
import { lockShopeeAccount,persistCommissionImportInTransaction } from "../../../../lib/shopee-import/persistence";
import { readCsvUpload } from "../../../../lib/shopee-import/upload";
import type { PreviewActionResult, PreviewConfirmation, PreviewDeps } from "../../../../lib/shopee-import/types";
import { buildShopeeClickPreview } from "../../../../lib/shopee-click-import/preview";
import { importShopeeClicks } from "../../../../lib/shopee-click-import/importer";
import { persistClickImportInTransaction } from "../../../../lib/shopee-click-import/persistence";
import type { ClickPreviewDeps } from "../../../../lib/shopee-click-import/types";
import { requireUser } from "../../../../lib/auth/session";

const realPreviewDeps: PreviewDeps = {
  async accountExists(id) { return Boolean(await prisma.shopeeAccount.findUnique({ where: { id }, select: { id: true } })); },
  loadCampaigns(id) { return loadShopeeCampaignCandidates(prisma, id); },
};
const clickPreviewDeps: ClickPreviewDeps = realPreviewDeps;

export async function previewShopeeCommissionAction(shopeeAccountId:number,formData:FormData):Promise<PreviewActionResult>{await requireUser();try{const upload=await readCsvUpload(shopeeAccountId,formData,MAX_COMMISSION_CSV_BYTES);return {success:true,preview:await buildShopeeCommissionPreview({shopeeAccountId,...upload},realPreviewDeps)}}catch(error){console.error("[Shopee Commission Preview]",error);return {success:false,message:publicImportMessage(error)}}}

export async function importShopeeCommissionAction(shopeeAccountId:number,confirmation:PreviewConfirmation,formData:FormData){await requireUser();try{validatePreviewConfirmation(confirmation);const upload=await readCsvUpload(shopeeAccountId,formData,MAX_COMMISSION_CSV_BYTES);const receipt=await importShopeeCommissions({...upload,shopeeAccountId,confirmation},{withTransaction:work=>prisma.$transaction(work,{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:30000}),lockAccount:lockShopeeAccount,loadCampaigns:loadShopeeCampaignCandidates,loadClickaduConfigs:(tx,id)=>tx.clickaduCampaignConfig.findMany({where:{shopeeAccountId:id},select:{id:true,sourceTag:true}}),loadAdsterraConfigs:(tx,id)=>tx.adsterraCampaignConfig.findMany({where:{shopeeAccountId:id},select:{id:true,sourceTag:true}}),persist:persistCommissionImportInTransaction});revalidatePath(`/shopee/${shopeeAccountId}/import`);revalidatePath(`/shopee/${shopeeAccountId}/clickadu-roi`);revalidatePath(`/shopee/${shopeeAccountId}/adsterra-roi`);return {success:true as const,receipt}}catch(error){console.error("[Shopee Commission Import]",error);return {success:false as const,message:publicImportMessage(error,"import")}}}

export async function previewShopeeClickAction(shopeeAccountId:number,formData:FormData){await requireUser();try{const upload=await readCsvUpload(shopeeAccountId,formData,MAX_CLICK_CSV_BYTES);return {success:true as const,preview:await buildShopeeClickPreview({shopeeAccountId,...upload},clickPreviewDeps)}}catch(error){console.error("[Shopee Click Preview]",error);return {success:false as const,message:publicImportMessage(error)}}}
export async function importShopeeClickAction(shopeeAccountId:number,confirmation:PreviewConfirmation,formData:FormData){await requireUser();try{validatePreviewConfirmation(confirmation);const upload=await readCsvUpload(shopeeAccountId,formData,MAX_CLICK_CSV_BYTES);const receipt=await importShopeeClicks({...upload,shopeeAccountId,confirmation},{withTransaction:work=>prisma.$transaction(work,{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:30000}),lockAccount:lockShopeeAccount,loadCampaigns:loadShopeeCampaignCandidates,persist:persistClickImportInTransaction});revalidatePath(`/shopee/${shopeeAccountId}/import`);return {success:true as const,receipt}}catch(error){console.error("[Shopee Click Import]",error);return {success:false as const,message:publicImportMessage(error,"import")}}}

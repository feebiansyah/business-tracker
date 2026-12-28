"use server";
import { revalidatePath } from "next/cache";
import { Prisma } from "../../../../lib/generated/prisma/client";
import { prisma } from "../../../../lib/prisma";
import { publicImportMessage } from "../../../../lib/shopee-import/errors";
import { MAX_COMMISSION_CSV_BYTES } from "../../../../lib/shopee-import/constants";
import { previewAdSetCommissions, importAdSetCommissions, previewAdSetClicks, importAdSetClicks } from "../../../../lib/shopee-import/adset-import";
import { validatePreviewConfirmation } from "../../../../lib/shopee-import/importer";
import { readCsvUpload } from "../../../../lib/shopee-import/upload";
import type { PreviewActionResult, PreviewConfirmation } from "../../../../lib/shopee-import/types";
import { requireUser } from "../../../../lib/auth/session";

export async function previewShopeeCommissionAction(shopeeAccountId:number,formData:FormData):Promise<PreviewActionResult>{await requireUser();try{const upload=await readCsvUpload(shopeeAccountId,formData,MAX_COMMISSION_CSV_BYTES);return {success:true,preview:await previewAdSetCommissions({shopeeAccountId,...upload},prisma)}}catch(error){console.error("[Shopee Commission Preview]",error);return {success:false,message:publicImportMessage(error)}}}

export async function importShopeeCommissionAction(shopeeAccountId:number,confirmation:PreviewConfirmation,formData:FormData){await requireUser();try{validatePreviewConfirmation(confirmation);const upload=await readCsvUpload(shopeeAccountId,formData,MAX_COMMISSION_CSV_BYTES);const receipt=await importAdSetCommissions({...upload,shopeeAccountId,confirmation},{withTransaction:work=>prisma.$transaction(work,{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:30000})});revalidatePath(`/shopee/${shopeeAccountId}/import`);revalidatePath(`/shopee/${shopeeAccountId}/clickadu-roi`);revalidatePath(`/shopee/${shopeeAccountId}/adsterra-roi`);return {success:true as const,receipt}}catch(error){console.error("[Shopee Commission Import]",error);return {success:false as const,message:publicImportMessage(error,"import")}}}

export async function previewShopeeClickAction(shopeeAccountId:number,formData:FormData){await requireUser();try{const upload=await readCsvUpload(shopeeAccountId,formData);return {success:true as const,preview:await previewAdSetClicks({shopeeAccountId,...upload},prisma)}}catch(error){console.error("[Shopee Click Preview]",error);return {success:false as const,message:publicImportMessage(error)}}}
export async function importShopeeClickAction(shopeeAccountId:number,confirmation:PreviewConfirmation,formData:FormData){await requireUser();try{validatePreviewConfirmation(confirmation);const upload=await readCsvUpload(shopeeAccountId,formData);const receipt=await importAdSetClicks({...upload,shopeeAccountId,confirmation},{withTransaction:work=>prisma.$transaction(work,{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:30000})});revalidatePath(`/shopee/${shopeeAccountId}/import`);return {success:true as const,receipt}}catch(error){console.error("[Shopee Click Import]",error);return {success:false as const,message:publicImportMessage(error,"import")}}}

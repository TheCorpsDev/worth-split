import { z } from 'zod';
import { defaultLocale,localeSchema } from '../i18n/locale.js';
import { canCountAs,flowChoiceSchema } from '../domain/flows.js';
import { centsSchema,daySchema,positiveCentsSchema,quantitySchema,signedCentsSchema } from '../http/validation.js';
import { BUCKET_LOGO_MAX_BYTES,BucketLogoError,LOGO_BACKGROUNDS,parseBucketLogo } from './bucketLogo.js';
import { BUCKET_TYPES } from './bucketTypes.js';
import { updateReminderInput } from './balanceReminders.js';
import { goalDateSchema } from './goals.js';
import { HOLDING_MOVEMENTS,MAX_HOLDINGS,VALUE_TRACKING } from './holdings.js';
import { isinSchema } from './isin.js';
import { PRODUCT_TYPES } from './institutions.js';

const timestamp=z.string().min(1).max(40).refine(value=>!Number.isNaN(Date.parse(value)),'Invalid timestamp');
const date=daySchema;
const monthDate=z.string().regex(/^(19|20|21)\d{2}-(0[1-9]|1[0-2])-01$/);
const uuid=z.string().uuid();
const cents=centsSchema;
const positiveCents=positiveCentsSchema;
const signedCents=signedCentsSchema;
// Come `btrim` nei CHECK del database, che toglie soltanto gli spazi.
const notBlank=(value:string)=>/[^ ]/.test(value);

// Quanti problemi si raccolgono prima di fermarsi: ne basta uno per rifiutare il file.
const MAX_ISSUES=20;

/**
 * Un elenco del backup: si ferma alla prima riga sbagliata. `z.array` le
 * controllerebbe tutte, e il lavoro crescerebbe con gli errori e non con i dati.
 */
const rows=<Row extends z.ZodType>(row:Row)=>z.array(z.unknown()).transform((items,context):z.output<Row>[]=>{
  const parsed:z.output<Row>[]=[];
  for(const [index,item] of items.entries()){
    const result=row.safeParse(item);
    if(!result.success){
      for(const issue of result.error.issues.slice(0,MAX_ISSUES))context.addIssue({code:'custom',message:issue.message,path:[index,...issue.path]});
      return z.NEVER;
    }
    parsed.push(result.data);
  }
  return parsed;
});

const templateItemSchema=z.object({
  bucketLegacyId:uuid,
  amountCents:positiveCents.nullish(),
  percentageBasisPoints:z.number().int().min(1).max(10000).nullish(),
  // Backups made before the remainder bucket existed have no such field.
  receivesRemainder:z.boolean().default(false),
  sortOrder:z.number().int(),
});
const templateSchema=z.object({
  legacyId:uuid,
  name:z.string().min(1).max(60),
  mode:z.enum(['fixed','percentage']),
  items:rows(templateItemSchema),
  createdAt:timestamp,
  updatedAt:timestamp,
}).superRefine((template,context)=>{
  const fixed=template.mode==='fixed';
  if(template.items.some(item=>fixed?!item.amountCents||item.percentageBasisPoints!=null:!item.percentageBasisPoints||item.amountCents!=null)){
    context.addIssue({code:'custom',message:'Invalid template items'});
  }
  const remainders=template.items.filter(item=>item.receivesRemainder).length;
  if(remainders>1||(fixed&&remainders>0))context.addIssue({code:'custom',message:'Invalid remainder bucket'});
  if(!fixed&&template.items.reduce((sum,item)=>sum+(item.percentageBasisPoints??0),0)!==10000){
    context.addIssue({code:'custom',message:'Percentages must total 100%'});
  }
});

// The logo travels as base64 inside the file; the same checks as the upload
// apply, so an import cannot store an image the API would have refused.
const logoSchema=z.object({
  mime:z.enum(['image/jpeg','image/png','image/webp']),
  data:z.string().min(1).max(Math.ceil(BUCKET_LOGO_MAX_BYTES*4/3)+4),
}).superRefine((logo,context)=>{
  try{parseBucketLogo(`data:${logo.mime};base64,${logo.data}`)}
  catch(error){
    if(!(error instanceof BucketLogoError))throw error;
    context.addIssue({code:'custom',message:'Invalid bucket logo'});
  }
});

const bucketSchema=z.object({
  legacyId:uuid,
  name:z.string().min(1).max(60),
  description:z.string().max(300).nullable(),
  type:z.enum(BUCKET_TYPES),
  balanceCents:cents,
  currency:z.literal('EUR'),
  icon:z.string().min(1).max(30),
  color:z.string().regex(/^#[0-9a-fA-F]{6}$/),
  monthlyTargetCents:cents.nullable(),
  sortOrder:z.number().int(),
  includeInTotal:z.boolean(),
  // I backup di prima della scelta per Andamento non hanno questo campo.
  inTrends:z.boolean().default(true),
  // Backups created before bucket logos and institutions have none of these fields.
  logo:logoSchema.nullable().default(null),
  logoBackground:z.enum(LOGO_BACKGROUNDS).default('auto'),
  // Backups made before the withdrawal brake existed have no such field.
  withdrawalProtected:z.boolean().default(false),
  valueTracking:z.enum(VALUE_TRACKING).nullable().default(null),
  institution:z.string().min(1).max(60).nullable().default(null),
  productType:z.enum(PRODUCT_TYPES).nullable().default(null),
  accountReference:z.string().min(1).max(40).nullable().default(null),
  updateReminder:updateReminderInput.transform(value=>value??null),
  balanceConfirmedAt:timestamp.nullable().default(null),
  goalTargetCents:positiveCentsSchema.nullable().default(null),
  goalDate:goalDateSchema.nullable().default(null),
  archivedAt:timestamp.nullable(),
  createdAt:timestamp,
  updatedAt:timestamp,
});

const operationSchema=z.object({
  legacyId:uuid,
  kind:z.enum(['adjustment','transfer','distribution','rebalance']),
  note:z.string().max(300).nullable(),
  idempotencyKey:uuid.nullable(),
  occurredAt:timestamp,
  createdAt:timestamp,
  // I backup di prima delle entrate e uscite in Andamento non hanno questo campo.
  countsAs:flowChoiceSchema.nullable().default(null),
  entries:rows(z.object({
    bucketLegacyId:uuid,
    amountCents:signedCents,
    balanceAfterCents:cents,
  })).refine(entries=>entries.length>0,'An operation needs at least one entry'),
}).refine(({countsAs,entries})=>countsAs===null||canCountAs(entries.reduce((sum,entry)=>sum+BigInt(entry.amountCents),0n),countsAs),{message:'The operation cannot be counted that way',path:['countsAs']});

const settingsSchema=z.object({
  currency:z.literal('EUR'),
  // Un backup senza lingua, o con una che qui non c'è, si importa in italiano.
  locale:localeSchema.catch(defaultLocale),
  theme:z.enum(['light','dark','system']),
  hideAmounts:z.boolean(),
  quickAmountsCents:z.array(positiveCents).min(1).max(8),
  notifyStaleReminder:z.boolean().default(false),
  notifyPlannedDue:z.boolean().default(false),
  notifyBalanceReminder:z.boolean().default(true),
  updatedAt:timestamp,
});

const plannedExpenseSchema=z.object({
  legacyId:uuid,
  bucketLegacyId:uuid,
  name:z.string().min(1).max(120).refine(notBlank,'The name is blank'),
  description:z.string().max(300).refine(notBlank,'The description is blank').nullable().default(null),
  category:z.enum(['subscription','installment','one_time','other']).default('other'),
  amountCents:positiveCents,
  amountMode:z.enum(['fixed','estimated']),
  frequency:z.enum(['monthly','bimonthly','quarterly','semiannual','annual','once']),
  dueRule:z.enum(['month','exact','start','mid','end']).default('month'),
  dueDay:z.number().int().min(1).max(31).nullable(),
  dueDate:date.nullable(),
  startMonth:monthDate,
  durationMonths:z.number().int().positive().max(1200).nullable(),
  archivedAt:timestamp.nullable(),
  createdAt:timestamp,
  updatedAt:timestamp,
}).superRefine((expense,context)=>{
  if(expense.frequency!=='once'){
    if(expense.dueDate!==null)context.addIssue({code:'custom',message:'Monthly planned expenses cannot have an exact due date',path:['dueDate']});
    if(expense.dueRule==='exact'&&expense.dueDay===null)context.addIssue({code:'custom',message:'Monthly exact due dates require a day',path:['dueDay']});
    if(expense.dueRule!=='exact'&&expense.dueDay!==null)context.addIssue({code:'custom',message:'Approximate due dates cannot have a day',path:['dueDay']});
    if(expense.frequency!=='monthly'&&expense.durationMonths!==null)context.addIssue({code:'custom',message:'Only monthly planned expenses can have a duration',path:['durationMonths']});
    return;
  }
  if(expense.durationMonths!==null)context.addIssue({code:'custom',message:'One-time planned expenses cannot have a duration',path:['durationMonths']});
  if(expense.dueRule==='exact'&&expense.dueDate===null)context.addIssue({code:'custom',message:'One-time exact due dates require a date',path:['dueDate']});
  if(expense.dueRule==='exact'&&expense.dueDate!==null&&expense.dueDate.slice(0,7)!==expense.startMonth.slice(0,7)){
    context.addIssue({code:'custom',message:'One-time exact due date must fall in start month',path:['dueDate']});
  }
  if(expense.dueRule!=='exact'&&(expense.dueDay!==null||expense.dueDate!==null)){
    context.addIssue({code:'custom',message:'Approximate due dates cannot have exact date data'});
  }
  if(expense.dueDay!==null)context.addIssue({code:'custom',message:'One-time planned expenses cannot have a due day',path:['dueDay']});
});

const plannedExpenseOccurrenceSchema=z.object({
  legacyId:uuid,
  plannedExpenseLegacyId:uuid,
  period:monthDate,
  amountCents:positiveCents,
  dueDate:date,
  status:z.enum(['open','completed']),
  completedAt:timestamp.nullable(),
  createdAt:timestamp,
  updatedAt:timestamp,
}).superRefine((occurrence,context)=>{
  if(occurrence.status==='completed'&&occurrence.completedAt===null){
    context.addIssue({code:'custom',message:'Completed occurrences require a completion timestamp',path:['completedAt']});
  }
  if(occurrence.status==='open'&&occurrence.completedAt!==null){
    context.addIssue({code:'custom',message:'Open occurrences cannot have a completion timestamp',path:['completedAt']});
  }
});

const plannedExpensePaymentSchema=z.object({
  legacyId:uuid,
  occurrenceLegacyId:uuid,
  operationLegacyId:uuid,
  amountCents:signedCents,
  note:z.string().max(300).nullable(),
  idempotencyKey:uuid,
  createdAt:timestamp,
});

const plannedExpenseEstimatedTotalVisibilitySchema=z.object({
  legacyId:uuid,
  plannedExpenseLegacyId:uuid,
  effectiveMonth:monthDate,
  includedInEstimatedTotal:z.boolean(),
  createdAt:timestamp,
  updatedAt:timestamp,
});

const institutionCheckSchema=z.object({
  institution:z.string().min(1).max(60),
  actualBalanceCents:cents,
  checkedAt:timestamp,
});

const bucketHoldingSchema=z.object({
  bucketLegacyId:uuid,
  isin:isinSchema,
  name:z.string().min(1).max(80),
  quantity:quantitySchema,
  costCents:cents,
  lastPurchaseCents:positiveCentsSchema.nullable().default(null),
  cashbackCents:cents.default('0'),
  createdAt:timestamp,
});

const holdingMovementSchema=z.object({
  bucketLegacyId:uuid,
  kind:z.enum(HOLDING_MOVEMENTS),
  isin:isinSchema,
  name:z.string().min(1).max(80),
  quantity:z.string().regex(/^-?\d{1,9}(\.\d{1,8})?$/),
  amountCents:z.string().regex(/^-?\d{1,15}$/),
  priceEur:quantitySchema.nullable(),
  createdAt:timestamp,
});

const bucketValuationSchema=z.object({
  bucketLegacyId:uuid,
  valuedOn:date,
  valueCents:cents,
  balanceCents:cents,
  valuedAt:timestamp,
});

const backupSchema=z.object({
  format:z.literal('worth-split-backup'),
  exportedAt:timestamp,
  buckets:rows(bucketSchema),
  operations:rows(operationSchema),
  templates:rows(templateSchema),
  // These defaults keep backups created before planned expenses importable.
  plannedExpenses:rows(plannedExpenseSchema).default([]),
  plannedExpenseOccurrences:rows(plannedExpenseOccurrenceSchema).default([]),
  plannedExpensePayments:rows(plannedExpensePaymentSchema).default([]),
  plannedExpenseEstimatedTotalVisibility:rows(plannedExpenseEstimatedTotalVisibilitySchema).default([]),
  institutionChecks:rows(institutionCheckSchema).default([]),
  bucketValuations:rows(bucketValuationSchema).default([]),
  bucketHoldings:rows(bucketHoldingSchema).default([]),
  holdingMovements:rows(holdingMovementSchema).default([]),
  settings:settingsSchema,
}).superRefine((backup,context)=>{
  let reported=0;
  const report=(issue:{message:string;path:(string|number)[]})=>{
    reported+=1;
    if(reported<=MAX_ISSUES)context.addIssue({code:'custom',...issue});
  };
  // Each legacy id names exactly one row: references could not be remapped otherwise.
  const unique=(collection:'buckets'|'operations'|'plannedExpenses'|'plannedExpenseOccurrences',items:Array<{legacyId:string}>)=>{
    const seen=new Set<string>();
    for(const [index,item] of items.entries()){
      if(seen.has(item.legacyId))report({message:'Duplicate legacy id',path:[collection,index,'legacyId']});
      seen.add(item.legacyId);
    }
  };
  unique('buckets',backup.buckets);
  unique('operations',backup.operations);
  unique('plannedExpenses',backup.plannedExpenses);
  unique('plannedExpenseOccurrences',backup.plannedExpenseOccurrences);
  const bucketIds=new Set(backup.buckets.map(bucket=>bucket.legacyId));
  const operationIds=new Set(backup.operations.map(operation=>operation.legacyId));
  const plannedExpenseIds=new Set(backup.plannedExpenses.map(expense=>expense.legacyId));
  const occurrenceIds=new Set(backup.plannedExpenseOccurrences.map(occurrence=>occurrence.legacyId));
  for(const [operationIndex,operation] of backup.operations.entries()){
    for(const [entryIndex,entry] of operation.entries.entries()){
      if(!bucketIds.has(entry.bucketLegacyId))report({message:'Operation references a missing bucket',path:['operations',operationIndex,'entries',entryIndex,'bucketLegacyId']});
    }
  }
  for(const [templateIndex,template] of backup.templates.entries()){
    for(const [itemIndex,item] of template.items.entries()){
      if(!bucketIds.has(item.bucketLegacyId))report({message:'Template references a missing bucket',path:['templates',templateIndex,'items',itemIndex,'bucketLegacyId']});
    }
  }
  const institutions=new Set(backup.buckets.filter(bucket=>bucket.archivedAt===null&&bucket.institution!==null).map(bucket=>bucket.institution));
  const checked=new Set<string>();
  for(const [checkIndex,check] of backup.institutionChecks.entries()){
    if(!institutions.has(check.institution)){
      report({message:'Institution check references an institution no active bucket uses',path:['institutionChecks',checkIndex,'institution']});
    }
    if(checked.has(check.institution))report({message:'Duplicate institution check',path:['institutionChecks',checkIndex,'institution']});
    checked.add(check.institution);
  }
  const held=new Set<string>();
  const heldInBucket=new Map<string,number>();
  for(const [holdingIndex,holding] of backup.bucketHoldings.entries()){
    if(!bucketIds.has(holding.bucketLegacyId))report({message:'Holding references a missing bucket',path:['bucketHoldings',holdingIndex,'bucketLegacyId']});
    const key=`${holding.bucketLegacyId} ${holding.isin}`;
    if(held.has(key))report({message:'Duplicate holding',path:['bucketHoldings',holdingIndex,'isin']});
    held.add(key);
    // Lo stesso limite di quando si aggiunge un titolo dall'app.
    const count=(heldInBucket.get(holding.bucketLegacyId)??0)+1;
    heldInBucket.set(holding.bucketLegacyId,count);
    if(count===MAX_HOLDINGS+1)report({message:'Too many holdings in one bucket',path:['bucketHoldings',holdingIndex,'bucketLegacyId']});
  }
  for(const [movementIndex,movement] of backup.holdingMovements.entries()){
    if(!bucketIds.has(movement.bucketLegacyId))report({message:'Holding movement references a missing bucket',path:['holdingMovements',movementIndex,'bucketLegacyId']});
  }
  const valued=new Set<string>();
  for(const [valuationIndex,valuation] of backup.bucketValuations.entries()){
    if(!bucketIds.has(valuation.bucketLegacyId))report({message:'Valuation references a missing bucket',path:['bucketValuations',valuationIndex,'bucketLegacyId']});
    const key=`${valuation.bucketLegacyId} ${valuation.valuedOn}`;
    if(valued.has(key))report({message:'Duplicate valuation',path:['bucketValuations',valuationIndex,'valuedOn']});
    valued.add(key);
  }
  for(const [expenseIndex,expense] of backup.plannedExpenses.entries()){
    if(!bucketIds.has(expense.bucketLegacyId))report({message:'Planned expense references a missing bucket',path:['plannedExpenses',expenseIndex,'bucketLegacyId']});
  }
  for(const [occurrenceIndex,occurrence] of backup.plannedExpenseOccurrences.entries()){
    if(!plannedExpenseIds.has(occurrence.plannedExpenseLegacyId)){
      report({message:'Planned expense occurrence references a missing planned expense',path:['plannedExpenseOccurrences',occurrenceIndex,'plannedExpenseLegacyId']});
    }
  }
  for(const [paymentIndex,payment] of backup.plannedExpensePayments.entries()){
    if(!occurrenceIds.has(payment.occurrenceLegacyId)){
      report({message:'Planned expense payment references a missing occurrence',path:['plannedExpensePayments',paymentIndex,'occurrenceLegacyId']});
    }
    if(!operationIds.has(payment.operationLegacyId)){
      report({message:'Planned expense payment references a missing operation',path:['plannedExpensePayments',paymentIndex,'operationLegacyId']});
    }
  }
  for(const [visibilityIndex,visibility] of backup.plannedExpenseEstimatedTotalVisibility.entries()){
    if(!plannedExpenseIds.has(visibility.plannedExpenseLegacyId)){
      report({message:'Planned expense visibility references a missing planned expense',path:['plannedExpenseEstimatedTotalVisibility',visibilityIndex,'plannedExpenseLegacyId']});
    }
  }
});

export type Backup=z.infer<typeof backupSchema>;

export function parseBackup(value:unknown):Backup{return backupSchema.parse(value)}

export function summarizeBackup(backup:Backup){
  return {
    buckets:backup.buckets.length,
    archivedBuckets:backup.buckets.filter(bucket=>bucket.archivedAt!==null).length,
    bucketLogos:backup.buckets.filter(bucket=>bucket.logo!==null).length,
    institutionChecks:backup.institutionChecks.length,
    bucketValuations:backup.bucketValuations.length,
    bucketHoldings:backup.bucketHoldings.length,
    operations:backup.operations.length,
    templates:backup.templates.length,
    plannedExpenses:backup.plannedExpenses.length,
    plannedExpenseOccurrences:backup.plannedExpenseOccurrences.length,
    plannedExpensePayments:backup.plannedExpensePayments.length,
    exportedAt:backup.exportedAt,
  };
}

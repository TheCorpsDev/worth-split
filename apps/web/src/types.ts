import type { Locale } from './lib/language';

export type BucketType = 'spending'|'saving'|'goal'|'investment'|'pension'|'cash'|'other';
export type LogoBackground = 'auto'|'white'|'black'|'color';
export type ProductType = 'current_account'|'savings_account'|'deposit_account'|'postal_savings'|'investment_account'|'pension_fund'|'prepaid_card'|'cash'|'other';
/** Buckets that share an institution, with the balance read there compared to their sum (all amounts in cents). */
export type Institution = { name:string; balanceCents:string; bucketCount:number; bucketIds:string[]; actualBalanceCents:string|null; checkedAt:string|null; differenceCents:string|null };
export type Bucket = { id:string; name:string; description?:string; type:BucketType; balanceCents:string; monthlyChangeCents:string; plannedExpenseCents?:string; currency:string; icon:string; color:string; monthlyTargetCents:string|null; sortOrder:number; includeInTotal:boolean; /** Falso finché non arrivano i primi soldi; assente con un server più vecchio. */ hasMovements?:boolean; /** Changes whenever the logo changes; null or absent without a logo. */ logoVersion?:string|null; logoBackground?:LogoBackground; /** Asks one more confirmation before money leaves the bucket. */ withdrawalProtected?:boolean; valueTracking?:ValueTracking|null; institution?:string|null; productType?:ProductType|null; accountReference?:string|null; /** Goal buckets only: amount to reach and the day to reach it by (YYYY-MM-DD). */ goalTargetCents?:string|null; goalDate?:string|null; /** Calendar to check the balance; dueOn is set while the latest reminder waits for an answer. */ updateReminder?:{everyMonths:number;nextOn:string;dueOn:string|null}|null; /** Latest market value, with the balance it was read against; null or absent when it is not followed. */ marketValue?:(Valuation&{/** Money put into the securities of the bucket, whose prices the value follows; null or absent when it is typed by hand. */investedCents?:string|null})|null };
/** What a bucket was worth on a day (YYYY-MM-DD) and the money paid in at that moment, in cents. */
/** How the market value of a bucket is followed; null: it is not. */
export type ValueTracking = 'manual'|'automatic';
export type Valuation = { valuedOn:string; valueCents:string; balanceCents:string };
/** A security found by ISIN, with its latest price in euro (decimal string, delayed). */
export type Instrument = { isin:string; name:string|null; priceEur:string; pricedAt:string };
/** Shares of a security in a bucket. quantity and priceEur are decimal strings; value and price are null until a price arrives. */
export type Holding = { id:string; isin:string; name:string; quantity:string; costCents:string; /** Its part of the latest purchase, to repeat it next time. */ lastPurchaseCents:string|null; /** Received as cashback: in the value, not in the cost. */ cashbackCents:string; valueCents:string|null; priceEur:string|null; pricedAt:string|null };
/** One line of the history of the securities; the lines of a purchase share createdAt. */
export type HoldingMovement = { id:string; kind:'added'|'purchase'|'cashback'|'edited'|'removed'; isin:string; name:string; quantity:string; amountCents:string; priceEur:string|null; createdAt:string };
export type NotificationSettings = { emailAvailable:boolean; staleReminder:boolean; plannedDue:boolean; balanceReminder:boolean };
/** A key of an AI assistant, as listed: the key itself is shown only when it is created. */
export type AgentKey = { id:string; name:string; lastFour:string; createdAt:string; expiresAt:string|null; lastUsedAt:string|null };
export type Dashboard = { totalCents:string; monthlyChangeCents:string; buckets:Bucket[] };
export type OperationEntry = { bucketId:string; bucketName:string; bucketIcon:string; bucketType:Bucket['type']; amountCents:string; balanceAfterCents:string };
export type Operation = { id:string; kind:'adjustment'|'transfer'|'distribution'|'rebalance'; note:string|null; occurredAt:string; entries:OperationEntry[] };
export type TrendBucket = Pick<Bucket,'id'|'name'|'type'|'color'|'includeInTotal'|'institution'> & { /** Se conta in Andamento: una scelta a parte da quella del totale della Home. */ inTrends:boolean; /** Eliminato dopo: c'è solo nei mesi in cui esisteva ancora. */ archived?:boolean; balanceCents:string };
export type TrendMonth = { month:string; totalCents:string; buckets:TrendBucket[] };
/** Come un movimento entra nei totali di Andamento: soldi entrati, spesi o nessuno dei due. */
export type FlowChoice = 'income'|'expense'|'none';
export type FlowSide = 'income'|'expense';
type UncountedFlow = { count:number; cents:string };
/** Entrate e uscite di un mese, nei bucket mostrati in Andamento. Le uscite sono positive; movedCents è arrivato dai bucket non mostrati, o ci è andato se è negativo. */
export type MonthlyFlow = { month:string; incomeCents:string; expenseCents:string; movedCents:string; uncountedIn:UncountedFlow; uncountedOut:UncountedFlow };
/** Un singolo movimento di quei totali. day è AAAA-MM-GG in Italia; bucketName è null quando sono più di uno; choice è null finché decide il segno. */
export type FlowMovement = { id:string; day:string; kind:Operation['kind']; note:string|null; plannedExpense:string|null; amountCents:string; bucketName:string|null; bucketCount:number; countsAs:FlowChoice; choice:FlowChoice|null };
export type PlannedExpenseAmountMode = 'fixed'|'estimated';
export type PlannedExpenseFrequency = 'monthly'|'bimonthly'|'quarterly'|'semiannual'|'annual'|'once';
export type PlannedExpenseDueRule = 'month'|'exact'|'start'|'mid'|'end';
export type PlannedExpenseCategory = 'subscription'|'installment'|'one_time'|'other';
export type PlannedExpenseStatus = 'open'|'completed';
export type PlannedExpenseBase = {
  id:string;
  name:string;
  description:string|null;
  category:PlannedExpenseCategory;
  bucketId:string;
  bucketName:string;
  bucketIcon:string|null;
  bucketType:Bucket['type'];
  bucketColor:string|null;
  amountCents:string;
  configuredAmountCents:string;
  amountMode:PlannedExpenseAmountMode;
  frequency:PlannedExpenseFrequency;
  dueRule:PlannedExpenseDueRule;
  dueDay:number|null;
  dueDate:string|null;
  startMonth:string;
  durationMonths:number|null;
  archivedAt:string|null;
  includedInEstimatedTotal:boolean;
};
export type PlannedExpense = PlannedExpenseBase & {
  period:string;
  status:PlannedExpenseStatus;
  actualAmountCents:string;
  paymentCount:number;
  completedAt:string|null;
};
export type ManagedPlannedExpense = PlannedExpenseBase;
export type EndedPlannedExpense = PlannedExpenseBase & { endedReason:'archived'|'duration'|string };
export type PlannedExpensesResponse = { expenses:PlannedExpense[]; endedExpenses:EndedPlannedExpense[] };
export type PlannedExpenseInput = {
  name:string;
  description:string|null;
  category:PlannedExpenseCategory;
  bucketId:string;
  amountCents:string;
  amountMode:PlannedExpenseAmountMode;
  frequency:PlannedExpenseFrequency;
  dueRule:PlannedExpenseDueRule;
  dueDay:number|null;
  dueDate:string|null;
  startMonth:string;
  durationMonths:number|null;
};
export type CurrentUser = {
  id:string;
  email:string;
  role:'user'|'admin';
  firstName:string|null;
  lastName:string|null;
  gender:'male'|'female'|null;
  /** Language of the app and of the e-mails; missing in the list of accounts. */
  locale?:Locale;
  isActive:boolean;
  mustChangePassword:boolean;
  /** Changes whenever the profile photo changes; null without a photo. */
  avatarVersion?:string|null;
  /** The account has a PIN that covers the app. Only about oneself: never in the account list. */
  hasPin?:boolean;
};
export type ManagedUser = CurrentUser & { createdAt:string; /** Pending invitation, also when expired; only in the account list. */ inviteExpiresAt?:string|null };

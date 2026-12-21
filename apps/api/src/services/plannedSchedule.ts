// Pure rules of the planned-expense calendar, shared by the routes and the e-mail reminders.

export type PlanForPayment = {
  id: string;
  name: string;
  bucketId: string;
  amountCents: string;
  frequency: 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'annual' | 'once';
  dueRule: 'month' | 'exact' | 'start' | 'mid' | 'end';
  dueDay: number | null;
  dueDate: string | null;
  startMonth: string;
  durationMonths: number | null;
  archivedAt: string | null;
};

export function monthAfter(month: string, offset: number): string {
  const [year, value] = month.split('-').map(Number) as [number, number];
  const result = new Date(Date.UTC(year, value - 1 + offset, 1));
  return `${result.getUTCFullYear()}-${String(result.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthlyDueDate(month: string, dueRule: PlanForPayment['dueRule'], dueDay: number | null): string {
  const [year, value] = month.split('-').map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(year, value, 0)).getUTCDate();
  const day = dueRule === 'month' || dueRule === 'start' ? 1 : dueRule === 'mid' ? 15 : dueRule === 'end' ? lastDay : Math.min(dueDay ?? 1, lastDay);
  return `${month}-${String(day).padStart(2, '0')}`;
}

export function dueDateFor(plan: PlanForPayment, month: string): string {
  if (plan.frequency === 'once' && plan.dueRule === 'exact') return plan.dueDate!;
  return monthlyDueDate(month, plan.dueRule, plan.dueDay);
}

function monthsBetween(startMonth: string, month: string): number {
  const [startYear, startValue] = startMonth.split('-').map(Number) as [number, number];
  const [year, value] = month.split('-').map(Number) as [number, number];
  return (year - startYear) * 12 + value - startValue;
}

function recurrenceInterval(frequency: PlanForPayment['frequency']): number {
  return ({ monthly: 1, bimonthly: 2, quarterly: 3, semiannual: 6, annual: 12, once: 0 })[frequency];
}

export function isActiveInMonth(plan: Pick<PlanForPayment, 'frequency' | 'startMonth' | 'durationMonths'>, month: string): boolean {
  if (plan.frequency === 'once') return plan.startMonth === month;
  if (plan.startMonth > month) return false;
  if (monthsBetween(plan.startMonth, month) % recurrenceInterval(plan.frequency) !== 0) return false;
  return plan.durationMonths === null || monthAfter(plan.startMonth, plan.durationMonths) > month;
}

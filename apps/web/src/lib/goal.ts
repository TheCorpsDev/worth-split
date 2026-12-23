import { dateFormat } from './language';

/** Progress towards a goal bucket's target. Amounts stay in integer cents (bigint). */
export type GoalProgress={
  /** Whole percent, 0 to 100 (rounded down, so 100 means the target is really reached). */
  percent:number;
  remainingCents:bigint;
  reached:boolean;
  /** The date has passed and the target is not reached. */
  overdue:boolean;
  /** What to set aside each month to arrive on time; null without a future date or once reached. */
  monthlyCents:bigint|null;
};

const DAY_MS=86_400_000;
const MONTH_DAYS=30.4375;

function dayNumber(value:Date){return Date.UTC(value.getFullYear(),value.getMonth(),value.getDate())}
function parseGoalDate(value:string){const [year,month,day]=value.split('-').map(Number);return Date.UTC(year!,month!-1,day!)}

export function goalProgress(balanceCents:string,targetCents:string,goalDate?:string|null,today:Date=new Date()):GoalProgress{
  const balance=BigInt(balanceCents);
  const target=BigInt(targetCents);
  const reached=balance>=target;
  const remainingCents=reached?0n:target-balance;
  const percent=balance<=0n?0:reached?100:Number(balance*100n/target);
  let overdue=false;
  let monthlyCents:bigint|null=null;
  if(goalDate&&!reached){
    const daysLeft=Math.round((parseGoalDate(goalDate)-dayNumber(today))/DAY_MS);
    if(daysLeft<0)overdue=true;
    else{
      const months=BigInt(Math.max(1,Math.round(daysLeft/MONTH_DAYS)));
      monthlyCents=(remainingCents+months-1n)/months;
    }
  }
  return {percent,remainingCents,reached,overdue,monthlyCents};
}

const dateFormatter=dateFormat({day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
export function formatGoalDate(value:string){return dateFormatter.format(new Date(`${value}T00:00:00Z`))}

/** Whether a bucket has a goal worth showing: it is a goal bucket and a target is set. */
export function hasGoal(bucket:{type:string;goalTargetCents?:string|null}){return bucket.type==='goal'&&!!bucket.goalTargetCents}

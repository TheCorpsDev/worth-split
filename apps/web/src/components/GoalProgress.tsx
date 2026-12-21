import { formatEuro } from '../lib/money';
import { formatGoalDate,goalProgress } from '../lib/goal';
import type { Bucket } from '../types';

type GoalBucket=Pick<Bucket,'balanceCents'|'goalTargetCents'|'goalDate'|'color'>;

/**
 * Progress towards a goal. `hero` sits on the coloured header of a bucket and
 * says everything; `tile` is the thin version for the Home tile.
 */
export function GoalProgress({bucket,hidden,variant}:{bucket:GoalBucket;hidden:boolean;variant:'hero'|'tile'}){
  if(!bucket.goalTargetCents)return null;
  const goal=goalProgress(bucket.balanceCents,bucket.goalTargetCents,bucket.goalDate);
  const bar=<div className="goal-bar" role="progressbar" aria-label="Avanzamento dell’obiettivo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={goal.percent} style={{'--goal-color':bucket.color} as React.CSSProperties}><span style={{width:`${goal.percent}%`}}/></div>;
  const missing=formatEuro(goal.remainingCents,hidden);
  let advice:string;
  if(goal.reached)advice='Obiettivo raggiunto';
  else if(!bucket.goalDate)advice=`Mancano ${missing}`;
  else if(goal.overdue)advice=`Scaduto il ${formatGoalDate(bucket.goalDate)} · mancano ${missing}`;
  else advice=`${formatEuro(goal.monthlyCents??goal.remainingCents,hidden)} al mese per arrivarci entro il ${formatGoalDate(bucket.goalDate)}`;
  if(variant==='tile')return <div className="goal goal-tile">{bar}<span className="mono goal-line"><strong>{goal.percent}%</strong> <span className="mu">{goal.reached?'raggiunto':`· mancano ${formatEuro(goal.remainingCents,hidden)}`}</span></span></div>;
  return <div className="goal goal-hero">
    {bar}
    <div className="mono goal-line"><span>{formatEuro(bucket.balanceCents,hidden)} di {formatEuro(bucket.goalTargetCents,hidden)}</span><strong>{goal.percent}%</strong></div>
    <div className="mono goal-sub">{advice}</div>
  </div>;
}

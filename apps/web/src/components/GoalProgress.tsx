import { useState } from 'react';
import { Info } from 'lucide-react';
import { HIDDEN_AMOUNT,euroParts,formatEuro } from '../lib/money';
import { goalTile } from '../i18n/goalTile';
import { Modal } from './Modal';
import { formatGoalDate,goalProgress } from '../lib/goal';
import type { Bucket } from '../types';
import { components as t } from '../i18n/components';

type GoalBucket=Pick<Bucket,'balanceCents'|'goalTargetCents'|'goalDate'|'color'>;

/**
 * Progress towards a goal. `hero` sits on the coloured header of a bucket and
 * says everything; `tile` is the thin version for the Home tile.
 */
export function GoalProgress({bucket,hidden,variant}:{bucket:GoalBucket;hidden:boolean;variant:'hero'|'tile'}){
  const [open,setOpen]=useState(false);
  if(!bucket.goalTargetCents)return null;
  const goal=goalProgress(bucket.balanceCents,bucket.goalTargetCents,bucket.goalDate);
  const bar=<div className="goal-bar" role="progressbar" aria-label={t.goalProgress} aria-valuemin={0} aria-valuemax={100} aria-valuenow={goal.percent} style={{'--goal-color':bucket.color} as React.CSSProperties}><span style={{width:`${goal.percent}%`}}/></div>;
  // On a very narrow tile the cents give way, so the line never wraps.
  const remaining=euroParts(goal.remainingCents);
  if(variant==='tile')return <div className="goal goal-tile">{bar}<span className="mono goal-line"><strong>{goal.percent}%</strong> <span className="mu">{goal.reached?t.goalReachedTile:goalTile.missing(hidden?HIDDEN_AMOUNT:<>{'€'}{remaining.whole}<span className="goal-cents">{remaining.decimals}</span></>)}</span></span></div>;
  return <>
    <div className="goal goal-hero">
      {bar}
      <div className="mono goal-line">
        <span>{t.goalOf(formatEuro(bucket.balanceCents,hidden),formatEuro(bucket.goalTargetCents,hidden))}</span>
        <span className="goal-percent"><strong>{goal.percent}%</strong><button type="button" className="goal-info" onClick={()=>setOpen(true)} aria-label={t.goalDetails}><Info aria-hidden="true"/></button></span>
      </div>
    </div>
    {open&&<Modal title={t.goalTitle} onClose={()=>setOpen(false)}><div className="stack">
      <div className="detail-grid">
        <div><span className="cap">{t.goalSaved}</span><strong className="mono">{formatEuro(bucket.balanceCents,hidden)}</strong></div>
        <div><span className="cap">{t.goalTarget}</span><strong className="mono">{formatEuro(bucket.goalTargetCents,hidden)}</strong></div>
        <div><span className="cap">{goal.reached?t.goalStatus:t.goalMissing}</span><strong className="mono">{goal.reached?t.goalReached:formatEuro(goal.remainingCents,hidden)}</strong></div>
        <div><span className="cap">{t.goalAdvance}</span><strong className="mono">{goal.percent}%</strong></div>
        {bucket.goalDate&&<div className={goal.monthlyCents!==null?undefined:'wide'}><span className="cap">{t.goalBy}</span><strong>{goal.overdue?t.goalOverdue(formatGoalDate(bucket.goalDate)):formatGoalDate(bucket.goalDate)}</strong></div>}
        {goal.monthlyCents!==null&&<div><span className="cap">{t.goalMonthly}</span><strong className="mono">{t.perMonth(formatEuro(goal.monthlyCents,hidden))}</strong></div>}
      </div>
      {goal.monthlyCents!==null&&<p className="mu goal-note">{t.goalEstimate}</p>}
    </div></Modal>}
  </>;
}

import { useState } from 'react';
import { Info } from 'lucide-react';
import { formatEuro } from '../lib/money';
import { Modal } from './Modal';
import { formatGoalDate,goalProgress } from '../lib/goal';
import type { Bucket } from '../types';

type GoalBucket=Pick<Bucket,'balanceCents'|'goalTargetCents'|'goalDate'|'color'>;

/**
 * Progress towards a goal. `hero` sits on the coloured header of a bucket and
 * says everything; `tile` is the thin version for the Home tile.
 */
export function GoalProgress({bucket,hidden,variant}:{bucket:GoalBucket;hidden:boolean;variant:'hero'|'tile'}){
  const [open,setOpen]=useState(false);
  if(!bucket.goalTargetCents)return null;
  const goal=goalProgress(bucket.balanceCents,bucket.goalTargetCents,bucket.goalDate);
  const bar=<div className="goal-bar" role="progressbar" aria-label="Avanzamento dell’obiettivo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={goal.percent} style={{'--goal-color':bucket.color} as React.CSSProperties}><span style={{width:`${goal.percent}%`}}/></div>;
  // On a very narrow tile the cents give way, so the line never wraps.
  const [euros,cents]=formatEuro(goal.remainingCents,hidden).split(',');
  if(variant==='tile')return <div className="goal goal-tile">{bar}<span className="mono goal-line"><strong>{goal.percent}%</strong> <span className="mu">{goal.reached?'raggiunto':<>mancano {euros}{cents&&<span className="goal-cents">,{cents}</span>}</>}</span></span></div>;
  return <>
    <div className="goal goal-hero">
      {bar}
      <div className="mono goal-line">
        <span>{formatEuro(bucket.balanceCents,hidden)} di {formatEuro(bucket.goalTargetCents,hidden)}</span>
        <span className="goal-percent"><strong>{goal.percent}%</strong><button type="button" className="goal-info" onClick={()=>setOpen(true)} aria-label="Dettagli dell’obiettivo"><Info aria-hidden="true"/></button></span>
      </div>
    </div>
    {open&&<Modal title="Il tuo obiettivo" onClose={()=>setOpen(false)}><div className="stack">
      <div className="detail-grid">
        <div><span className="cap">Messi da parte</span><strong className="mono">{formatEuro(bucket.balanceCents,hidden)}</strong></div>
        <div><span className="cap">Da raggiungere</span><strong className="mono">{formatEuro(bucket.goalTargetCents,hidden)}</strong></div>
        <div><span className="cap">{goal.reached?'Stato':'Mancano'}</span><strong className="mono">{goal.reached?'Raggiunto':formatEuro(goal.remainingCents,hidden)}</strong></div>
        <div><span className="cap">Avanzamento</span><strong className="mono">{goal.percent}%</strong></div>
        {bucket.goalDate&&<div className={goal.monthlyCents!==null?undefined:'wide'}><span className="cap">Entro il</span><strong>{formatGoalDate(bucket.goalDate)}{goal.overdue&&', scaduto'}</strong></div>}
        {goal.monthlyCents!==null&&<div><span className="cap">Da mettere da parte</span><strong className="mono">{formatEuro(goal.monthlyCents,hidden)} al mese</strong></div>}
      </div>
      {goal.monthlyCents!==null&&<p className="mu goal-note">Una stima: divide quanto manca per i mesi che restano. Non sposta soldi e non blocca nulla.</p>}
    </div></Modal>}
  </>;
}

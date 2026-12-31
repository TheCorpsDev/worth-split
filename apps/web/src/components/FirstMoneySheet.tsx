import { formatEuro } from '../lib/money';
import { dateFormat } from '../lib/language';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import type { FlowChoice } from '../types';
import { flows as t } from '../i18n/flows';
import { ChoiceOption } from './ChoiceOption';
import { Modal } from './Modal';

const fullDay=dateFormat({day:'numeric',month:'long',year:'numeric'});

/**
 * Domanda prima di registrare i primi soldi di un bucket: ciò che c'era già prima
 * di usare l'app fa parte del patrimonio, ma non è un'entrata. La risposta si
 * salva insieme al movimento.
 */
export function FirstMoneySheet({names,cents,onChoose,onCancel}:{names:string[];cents:bigint;onChoose:(countsAs:FlowChoice)=>void;onCancel:()=>void}){
  const {hidden}=useAmountPrivacy();
  return <Modal title={names.length===1?t.firstMoneyIn(names[0]!):t.firstMoneyInBuckets(names.length)} onClose={onCancel}><div className="choice-sheet">
    <p>{t.newBuckets(names.length)}, {fullDay.format(new Date())}</p>
    <div className="mono choice-amount">{formatEuro(cents,hidden,{sign:true})}</div>
    <div className="choice-list" role="group" aria-label={t.newOrHad}>
      <strong>{t.newOrHad}</strong>
      <ChoiceOption title={t.newMoney} hint={t.newMoneyHint} on={false} onChoose={()=>onChoose('income')}/>
      <ChoiceOption title={t.hadMoney} hint={t.hadMoneyHint} on={false} onChoose={()=>onChoose('none')}/>
    </div>
    <p>{t.changeLater}</p>
  </div></Modal>;
}

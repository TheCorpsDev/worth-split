/** Una di poche risposte che valgono appena premute, con una riga che dice cosa fa. */
export function ChoiceOption({title,hint,on,disabled=false,onChoose}:{title:string;hint:string;on:boolean;disabled?:boolean;onChoose:()=>void}){
  return <button type="button" className="choice-option" aria-pressed={on} disabled={disabled} onClick={onChoose}><span>{title}<small>{hint}</small></span><i aria-hidden="true"/></button>;
}

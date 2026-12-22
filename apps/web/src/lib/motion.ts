/** Animations that CSS alone cannot do. All of them step aside for "reduce motion". */
const EASE='cubic-bezier(0.22, 1, 0.36, 1)';
const mobileUi=()=>document.documentElement.dataset.mobileUi==='true';

function canAnimate(element:Element):boolean{
  return typeof element.animate==='function'&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** A new screen comes from the side it is on: ahead when opening, behind when going back. */
export function slideScreen(main:HTMLElement,direction:'forward'|'back'|'none'):void{
  if(!canAnimate(main))return;
  const offset=mobileUi()?28:12;
  const from=direction==='none'?'0 8px':`${direction==='forward'?offset:-offset}px 0`;
  main.animate([{opacity:0,translate:from},{opacity:1,translate:'0 0'}],{duration:mobileUi()?240:200,easing:EASE});
}

type Closing={backdrop:HTMLElement;cancelled:boolean};
let closing:Closing|null=null;

/**
 * Lets a dialog that React has just removed leave gracefully: a lifeless copy
 * slides away while the page below is already usable.
 */
export function leaveModal(backdrop:HTMLElement):void{
  const modal=backdrop.querySelector<HTMLElement>('.modal');
  // While the app is covered or being locked, no copy of its amounts may stay on screen.
  if(!modal||!canAnimate(modal)||document.documentElement.hasAttribute('data-covered'))return;
  const scrolled=[...backdrop.querySelectorAll<HTMLElement>('.modal, .drawer-body')].map(element=>element.scrollTop);
  const copy=backdrop.cloneNode(true) as HTMLElement;
  const current:Closing={backdrop,cancelled:false};
  closing=current;
  queueMicrotask(()=>{
    if(closing===current)closing=null;
    if(current.cancelled)return;
    copy.setAttribute('data-leaving','');
    copy.setAttribute('aria-hidden','true');
    copy.inert=true;
    copy.querySelectorAll('[id],[name],[role]').forEach(element=>['id','name','role'].forEach(name=>element.removeAttribute(name)));
    document.body.append(copy);
    [...copy.querySelectorAll<HTMLElement>('.modal, .drawer-body')].forEach((element,index)=>{element.scrollTop=scrolled[index]??0});
    const sheet=copy.querySelector<HTMLElement>('.modal')!;
    // Panels slide off whole, only the background clears; a centred card fades.
    const away=sheet.classList.contains('drawer')?{translate:'calc(100% + 24px) 0'}:mobileUi()?{translate:'0 100%'}:{translate:'0 12px',opacity:0};
    const timing={duration:mobileUi()?220:180,easing:'cubic-bezier(0.4, 0, 1, 1)',fill:'forwards'} as const;
    sheet.animate([{},away],timing);
    const fade=copy.animate([{},{backgroundColor:'transparent',backdropFilter:'none'}],timing);
    fade.onfinish=fade.oncancel=()=>copy.remove();
  });
}

/** A dialog opened in place of another: the background stays still and only the content changes. */
export function enterModal(backdrop:HTMLElement):void{
  if(!closing||closing.cancelled)return;
  closing.cancelled=true;
  if(closing.backdrop!==backdrop)backdrop.setAttribute('data-swap','');
}

const selectedPill='.on, .active, [aria-selected="true"], [aria-checked="true"], [aria-pressed="true"]';
const pillOf=(group:Element)=>[...group.children].find(child=>child.matches(selectedPill));

/** Slides the highlight of a segmented control, or of the navigation, to the option just chosen. */
export function slidePills():()=>void{
  const click=(event:MouseEvent)=>{
    const group=(event.target as Element|null)?.closest?.('.pills, .nav-links');
    const before=group&&pillOf(group);
    if(!group||!before)return;
    const from=before.getBoundingClientRect();
    requestAnimationFrame(()=>{
      const after=pillOf(group);
      if(!after||after===before||!group.isConnected||!canAnimate(after))return;
      const to=after.getBoundingClientRect();
      after.animate([
        {left:`${from.left-to.left}px`,right:`${to.right-from.right}px`,top:`${from.top-to.top}px`,bottom:`${to.bottom-from.bottom}px`},
        {left:'0px',right:'0px',top:'0px',bottom:'0px'},
      ],{duration:260,easing:EASE,pseudoElement:'::before'});
    });
  };
  document.addEventListener('click',click,true);
  return ()=>document.removeEventListener('click',click,true);
}

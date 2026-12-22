import { useEffect,useLayoutEffect,useRef } from 'react';
import { useLocation,useNavigationType } from 'react-router-dom';

/** How long a screen may take to load its content before its position is given up. */
const RESTORE_MS=1500;
const positions=new Map<string,number>();
const scrollTo=(top:number)=>{
  window.scrollTo({top,left:0,behavior:'auto'});
  document.scrollingElement?.scrollTo({top,left:0,behavior:'auto'});
};

/** New screens start from the top; going back returns to the point where the previous one was left. */
export function useScrollMemory(){
  const {key,pathname}=useLocation();
  const type=useNavigationType();
  const current=useRef({key,pathname});

  useLayoutEffect(()=>{
    const samePage=current.current.pathname===pathname&&current.current.key!==key;
    current.current={key,pathname};
    // Only the query changed (another month): the page stays where it is.
    if(samePage){positions.set(key,window.scrollY);return}
    const target=type==='POP'?positions.get(key)??0:0;
    scrollTo(target);
    const started=performance.now();
    let frame=0;
    const stop=()=>cancelAnimationFrame(frame);
    const retry=()=>{
      scrollTo(target);
      if(Math.abs(window.scrollY-target)>1&&performance.now()-started<RESTORE_MS)frame=requestAnimationFrame(retry);
    };
    frame=requestAnimationFrame(retry);
    // Whoever starts scrolling meanwhile wins.
    window.addEventListener('touchstart',stop,{passive:true});
    window.addEventListener('wheel',stop,{passive:true});
    return()=>{
      stop();
      window.removeEventListener('touchstart',stop);
      window.removeEventListener('wheel',stop);
    };
  },[key,pathname,type]);

  useEffect(()=>{
    // Noted while scrolling: when the page changes, the old content is already gone.
    const note=()=>positions.set(current.current.key,window.scrollY);
    window.addEventListener('scroll',note,{passive:true});
    return()=>window.removeEventListener('scroll',note);
  },[]);
}

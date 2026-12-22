import { useCallback,useEffect,useRef } from 'react';
import { useNavigate } from 'react-router-dom';

/** The router numbers its own entries: above zero, the previous one is a screen of this app. */
const hasPreviousScreen=()=>((window.history.state as {idx?:number}|null)?.idx??0)>0;

/**
 * Goes back to the screen the person came from, whatever it was. `fallback` is
 * only for a page opened directly (a link in an e-mail): it takes the place of
 * that page, so a second "back" does not open it again.
 */
export function useGoBack(fallback:string){
  const navigate=useNavigate();
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
  return useCallback(()=>{
    // A save that ends after leaving the page must not go back twice.
    if(!mounted.current)return;
    if(hasPreviousScreen())void navigate(-1);
    else void navigate(fallback,{replace:true});
  },[fallback,navigate]);
}

// @vitest-environment jsdom

import { useState } from 'react';
import { cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,describe,expect,it } from 'vitest';
import { DateField } from './DateField';

function Field(props:{initial?:string;min?:string;clearable?:boolean}){
  const [value,setValue]=useState(props.initial??'');
  return <><DateField label="Data" value={value} onChange={setValue} min={props.min} clearable={props.clearable}/><output>{value||'vuota'}</output></>;
}
const open=()=>fireEvent.click(screen.getByRole('button',{name:/^Data:/}));
const result=()=>document.querySelector('output');

describe('date field',()=>{
  afterEach(cleanup);

  it('chooses a day, also in another month and year, and closes',()=>{
    render(<Field initial="2027-03-22"/>);
    open();
    expect(screen.getByRole('button',{name:'lunedì 22 marzo 2027'})).toHaveAttribute('aria-pressed','true');
    fireEvent.click(screen.getByRole('button',{name:'Mese successivo'}));
    expect(screen.getByRole('button',{name:'giovedì 1 aprile 2027'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:/scegli mese e anno/}));
    fireEvent.click(screen.getByRole('button',{name:'Anno successivo'}));
    fireEvent.click(screen.getByRole('button',{name:'Febbraio 2028'}));
    fireEvent.click(screen.getByRole('button',{name:'martedì 29 febbraio 2028'}));
    expect(result()).toHaveTextContent('2028-02-29');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not go before the first allowed day',()=>{
    render(<Field initial="2027-03-22" min="2027-03-10"/>);
    open();
    expect(screen.getByRole('button',{name:'martedì 9 marzo 2027'})).toBeDisabled();
    expect(screen.getByRole('button',{name:'mercoledì 10 marzo 2027'})).toBeEnabled();
    expect(screen.getByRole('button',{name:'Mese precedente'})).toBeDisabled();
  });

  it('removes only an optional date',()=>{
    const {unmount}=render(<Field initial="2027-03-22"/>);
    open();
    expect(screen.queryByRole('button',{name:'Togli la data'})).toBeNull();
    unmount();
    render(<Field initial="2027-03-22" clearable/>);
    open();
    fireEvent.click(screen.getByRole('button',{name:'Togli la data'}));
    expect(result()).toHaveTextContent('vuota');
  });

  it('moves with the arrow keys, past the end of the month',async()=>{
    render(<Field initial="2027-03-31"/>);
    open();
    const last=screen.getByRole('button',{name:'mercoledì 31 marzo 2027'});
    await waitFor(()=>expect(last).toHaveFocus());
    fireEvent.keyDown(last,{key:'ArrowRight'});
    await waitFor(()=>expect(screen.getByRole('button',{name:'giovedì 1 aprile 2027'})).toHaveFocus());
  });
});

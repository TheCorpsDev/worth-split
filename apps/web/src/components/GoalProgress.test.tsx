// @vitest-environment jsdom

import { cleanup,fireEvent,render,screen,within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,describe,expect,it } from 'vitest';
import { hasGoal } from '../lib/goal';
import { GoalProgress } from './GoalProgress';

afterEach(cleanup);
const bucket={balanceCents:'120000',goalTargetCents:'300000',goalDate:null,color:'#EA6F9A'};

describe('GoalProgress',()=>{
  it('keeps the card short: amounts and percentage only, details behind the info button',()=>{
    render(<GoalProgress bucket={{...bucket,goalDate:'2099-12-31'}} hidden={false} variant="hero"/>);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow','40');
    expect(screen.getByText(/1\.200,00.*di.*3\.000,00/)).toBeInTheDocument();
    expect(screen.getByText('40%')).toBeInTheDocument();
    expect(screen.queryByText(/Mancano/)).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('explains missing amount, date and monthly saving in the info sheet',()=>{
    render(<GoalProgress bucket={{...bucket,goalDate:'2099-12-31'}} hidden={false} variant="hero"/>);
    fireEvent.click(screen.getByRole('button',{name:'Dettagli dell’obiettivo'}));
    const dialog=screen.getByRole('dialog');
    expect(within(dialog).getByText('Mancano')).toBeInTheDocument();
    expect(within(dialog).getByText('€1.800,00')).toBeInTheDocument();
    expect(within(dialog).getByText('31 dicembre 2099')).toBeInTheDocument();
    expect(within(dialog).getByText(/al mese/)).toBeInTheDocument();
  });
  it('flags a date that has passed and a goal that is reached',()=>{
    render(<GoalProgress bucket={{...bucket,goalDate:'2020-01-31'}} hidden={false} variant="hero"/>);
    fireEvent.click(screen.getByRole('button',{name:'Dettagli dell’obiettivo'}));
    expect(within(screen.getByRole('dialog')).getByText(/31 gennaio 2020, scaduto/)).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).queryByText(/al mese/)).toBeNull();
    cleanup();
    render(<GoalProgress bucket={{...bucket,balanceCents:'300000'}} hidden={false} variant="hero"/>);
    fireEvent.click(screen.getByRole('button',{name:'Dettagli dell’obiettivo'}));
    expect(within(screen.getByRole('dialog')).getByText('Raggiunto')).toBeInTheDocument();
  });
  it('hides the amounts like the rest of the app, and renders nothing without a target',()=>{
    const {container,rerender}=render(<GoalProgress bucket={bucket} hidden variant="hero"/>);
    fireEvent.click(screen.getByRole('button',{name:'Dettagli dell’obiettivo'}));
    expect(document.body.textContent).not.toContain('1.800');
    rerender(<GoalProgress bucket={{...bucket,goalTargetCents:null}} hidden={false} variant="hero"/>);
    expect(container).toBeEmptyDOMElement();
  });
  it('has a thin version for the Home tile',()=>{
    render(<GoalProgress bucket={bucket} hidden={false} variant="tile"/>);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(document.querySelector('.goal-line')).toHaveTextContent('40% mancano €1.800,00');
  });
  it('counts a bucket as having a goal only when it is a goal with a target',()=>{
    expect(hasGoal({type:'goal',goalTargetCents:'1000'})).toBe(true);
    expect(hasGoal({type:'goal',goalTargetCents:null})).toBe(false);
    expect(hasGoal({type:'saving',goalTargetCents:'1000'})).toBe(false);
  });
});

// @vitest-environment jsdom

import { cleanup,render,screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,describe,expect,it } from 'vitest';
import { hasGoal } from '../lib/goal';
import { GoalProgress } from './GoalProgress';

afterEach(cleanup);
const bucket={balanceCents:'120000',goalTargetCents:'300000',goalDate:null,color:'#EA6F9A'};

describe('GoalProgress',()=>{
  it('shows amount, percentage and what is missing',()=>{
    render(<GoalProgress bucket={bucket} hidden={false} variant="hero"/>);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow','40');
    expect(screen.getByText(/1\.200,00.*di.*3\.000,00/)).toBeInTheDocument();
    expect(screen.getByText('40%')).toBeInTheDocument();
    expect(screen.getByText('Mancano €1.800,00')).toBeInTheDocument();
  });
  it('says how much to set aside each month and when it is due',()=>{
    render(<GoalProgress bucket={{...bucket,goalDate:'2099-12-31'}} hidden={false} variant="hero"/>);
    expect(screen.getByText(/al mese per arrivarci entro il 31 dicembre 2099/)).toBeInTheDocument();
    expect(screen.queryByText(/Mancano/)).toBeNull();
  });
  it('flags a date that has passed and a goal that is reached',()=>{
    const {rerender}=render(<GoalProgress bucket={{...bucket,goalDate:'2020-01-31'}} hidden={false} variant="hero"/>);
    expect(screen.getByText(/Scaduto il 31 gennaio 2020 · mancano €1\.800,00/)).toBeInTheDocument();
    expect(screen.queryByText(/al mese/)).toBeNull();
    rerender(<GoalProgress bucket={{...bucket,balanceCents:'300000'}} hidden={false} variant="hero"/>);
    expect(screen.getByText('Obiettivo raggiunto')).toBeInTheDocument();
  });
  it('hides the amounts like the rest of the app, and renders nothing without a target',()=>{
    const {container,rerender}=render(<GoalProgress bucket={bucket} hidden variant="hero"/>);
    expect(container.textContent).not.toContain('1.800');
    rerender(<GoalProgress bucket={{...bucket,goalTargetCents:null}} hidden={false} variant="hero"/>);
    expect(container).toBeEmptyDOMElement();
  });
  it('has a thin version for the Home tile',()=>{
    render(<GoalProgress bucket={bucket} hidden={false} variant="tile"/>);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText(/mancano €1\.800,00/)).toBeInTheDocument();
  });
  it('counts a bucket as having a goal only when it is a goal with a target',()=>{
    expect(hasGoal({type:'goal',goalTargetCents:'1000'})).toBe(true);
    expect(hasGoal({type:'goal',goalTargetCents:null})).toBe(false);
    expect(hasGoal({type:'saving',goalTargetCents:'1000'})).toBe(false);
  });
});

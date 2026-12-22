// @vitest-environment jsdom

import { cleanup,fireEvent,screen,within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { renderPage } from '../test/renderPage';
import { Trends } from './Trends';

const {apiMock}=vi.hoisted(()=>({apiMock:vi.fn()}));

vi.mock('../lib/api',()=>({api:apiMock}));

function renderTrends(){return renderPage({routes:{'/':<Trends/>}})}

describe('Trends',()=>{
  beforeEach(()=>{
    apiMock.mockReset();
    apiMock.mockResolvedValue({months:[
      {month:'2026-06',totalCents:'10000',buckets:[{id:'bucket-1',name:'Risparmi',type:'saving',color:'#B49CFF',includeInTotal:true,balanceCents:'10000'}]},
      {month:'2026-07',totalCents:'20000',buckets:[{id:'bucket-1',name:'Risparmi',type:'saving',color:'#B49CFF',includeInTotal:true,balanceCents:'20000'}]},
      {month:'2026-08',totalCents:'30000',buckets:[{id:'bucket-1',name:'Risparmi',type:'saving',color:'#B49CFF',includeInTotal:true,balanceCents:'30000'}]},
    ]});
  });

  afterEach(cleanup);

  it('starts on the latest month and compares it with the previous one',async()=>{
    renderTrends();

    expect(await screen.findByText('Agosto 2026')).toBeInTheDocument();
    expect(screen.getByText('vs lug')).toBeInTheDocument();
    expect(screen.getAllByText('+€100,00').length).toBeGreaterThan(0);
    expect(screen.getByText('+200% 3m')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Composizione del patrimonio')).getByText('Risparmi')).toBeInTheDocument();
  });

  it('selects an earlier month from its bar',async()=>{
    renderTrends();

    fireEvent.click(await screen.findByRole('button',{name:/^Luglio 2026/}));

    expect(await screen.findByText('Luglio 2026')).toBeInTheDocument();
    expect(screen.getByText('vs giu')).toBeInTheDocument();
  });

  it('keeps every bar of the period visible when an earlier month is selected',async()=>{
    renderTrends();

    fireEvent.click(await screen.findByRole('button',{name:/^Giugno 2026/}));

    expect(await screen.findByText('Giugno 2026')).toBeInTheDocument();
    const bars=within(screen.getByRole('group',{name:/^Patrimonio mensile/})).getAllByRole('button');
    expect(bars.map(bar=>bar.getAttribute('aria-label')?.split(':')[0])).toEqual(['Giugno 2026','Luglio 2026','Agosto 2026']);
    expect(screen.getByRole('button',{name:/^Giugno 2026/})).toHaveAttribute('aria-pressed','true');

    fireEvent.click(screen.getByRole('button',{name:/^Agosto 2026/}));

    expect(await screen.findByText('Agosto 2026')).toBeInTheDocument();
    expect(within(screen.getByRole('group',{name:/^Patrimonio mensile/})).getAllByRole('button')).toHaveLength(3);
  });

  it('regroups the composition by institution and by type',async()=>{
    const base={color:'#B49CFF',includeInTotal:true};
    apiMock.mockResolvedValue({months:[{month:'2026-08',totalCents:'40000',buckets:[
      {...base,id:'a',name:'Conto',type:'spending',institution:'Fineco',balanceCents:'10000'},
      {...base,id:'b',name:'ETF',type:'investment',institution:'Fineco',balanceCents:'20000'},
      {...base,id:'c',name:'Portafoglio',type:'cash',institution:null,balanceCents:'10000'},
    ]}]});
    renderTrends();
    const card=await screen.findByLabelText('Composizione del patrimonio');
    expect(within(card).getByRole('button',{name:'Bucket'})).toHaveAttribute('aria-pressed','true');
    fireEvent.click(within(card).getByRole('button',{name:'Istituto'}));
    expect(within(card).getByText('Fineco').parentElement).toHaveTextContent('75%');
    expect(within(card).getByText('Senza istituto').parentElement).toHaveTextContent('25%');
    expect(within(card).queryByText('Conto')).not.toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button',{name:'Tipo'}));
    expect(within(card).getByText('Investimento')).toBeInTheDocument();
    expect(within(card).queryByText('Fineco')).not.toBeInTheDocument();
  });

  it('says where to set the institution when no bucket has one',async()=>{
    renderTrends();
    fireEvent.click(await screen.findByRole('button',{name:'Istituto'}));
    expect(screen.getByText(/Nessun bucket ha un istituto/)).toBeInTheDocument();
  });
});

// @vitest-environment jsdom

import { cleanup,fireEvent,screen,waitFor,within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import type { Bucket,Dashboard } from '../types';
import { renderPage } from '../test/renderPage';
import { MoveMoney } from './MoveMoney';

const buckets:Bucket[]=[
  {id:'00000000-0000-4000-8000-000000000001',name:'Risparmi',type:'saving',balanceCents:'10000',monthlyChangeCents:'0',currency:'EUR',icon:'piggy-bank',color:'#B49CFF',monthlyTargetCents:null,sortOrder:0,includeInTotal:true},
  {id:'00000000-0000-4000-8000-000000000002',name:'Spese',type:'spending',balanceCents:'5000',monthlyChangeCents:'0',currency:'EUR',icon:'wallet',color:'#FF826F',monthlyTargetCents:null,sortOrder:1,includeInTotal:true},
  {id:'00000000-0000-4000-8000-000000000003',name:'Fondo accantonamenti',type:'other',balanceCents:'2500',monthlyChangeCents:'0',currency:'EUR',icon:'layers',color:'#E6A44A',monthlyTargetCents:null,sortOrder:2,includeInTotal:true},
];
const dashboard:Dashboard={totalCents:'17500',monthlyChangeCents:'0',buckets};
const key='00000000-0000-4000-8000-000000000004';

const {apiMock}=vi.hoisted(()=>({apiMock:vi.fn()}));
vi.mock('../lib/api',()=>({api:apiMock,newKey:()=> '00000000-0000-4000-8000-000000000004'}));

function renderMove(mode:string){
  return renderPage({path:`/sposta/${mode}`,routes:{'/sposta/:mode':<MoveMoney/>,'/':<p>Home</p>}});
}

describe('MoveMoney',()=>{
  beforeEach(()=>{
    apiMock.mockReset();
    apiMock.mockImplementation((path:string)=>{
      if(path==='/dashboard')return Promise.resolve(dashboard);
      if(path==='/templates')return Promise.resolve({templates:[{id:'t1',name:'Stipendio',mode:'percentage',items:[{bucketId:buckets[0]!.id,amountCents:null,percentageBasisPoints:3333},{bucketId:buckets[1]!.id,amountCents:null,percentageBasisPoints:6667}]}]});
      return Promise.resolve({operationId:'00000000-0000-4000-8000-000000000005'});
    });
  });

  afterEach(cleanup);

  it('transfers with the keypad and the share shortcuts, then returns home',async()=>{
    renderMove('trasferisci');

    expect(await screen.findByRole('button',{name:'Da: Risparmi'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'25%'}));
    expect(screen.getByRole('button',{name:'Trasferisci €25,00'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Cancella'}));
    fireEvent.click(screen.getByRole('button',{name:'Inverti origine e destinazione'}));
    expect(screen.getByRole('button',{name:'Da: Spese'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Trasferisci €2,00'}));

    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/transfers',{method:'POST',body:JSON.stringify({fromBucketId:buckets[1]!.id,toBucketId:buckets[0]!.id,amountCents:'200',note:'',idempotencyKey:key})}));
    expect(await screen.findByText('Home')).toBeInTheDocument();
  });

  it('refuses a transfer larger than the source balance',async()=>{
    renderMove('trasferisci');

    fireEvent.change(await screen.findByLabelText('Importo'),{target:{value:'150'}});
    fireEvent.click(screen.getByRole('button',{name:'Trasferisci €150,00'}));

    expect(await screen.findByText('L’importo supera il saldo del bucket di origine.')).toBeInTheDocument();
    expect(apiMock).not.toHaveBeenCalledWith('/transfers',expect.anything());
  });

  it('applies a percentage template so the entries add up to the total exactly',async()=>{
    renderMove('distribuisci');

    fireEvent.change(await screen.findByLabelText('Totale da distribuire'),{target:{value:'100'}});
    fireEvent.click(await screen.findByRole('button',{name:'Stipendio'}));
    expect(screen.getByLabelText('Percentuale per Risparmi')).toHaveValue('33,33');
    fireEvent.click(screen.getByRole('button',{name:'Distribuisci €100,00'}));

    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/distributions',{method:'POST',body:JSON.stringify({totalCents:'10000',entries:[{bucketId:buckets[0]!.id,amountCents:'3333'},{bucketId:buckets[1]!.id,amountCents:'6667'}],note:'Template: Stipendio',idempotencyKey:key})}));
  });

  describe('percentage split',()=>{
    const [savings,spending,reserve]=buckets;
    const withTemplates=(templates:unknown[])=>apiMock.mockImplementation((path:string)=>{
      if(path==='/dashboard')return Promise.resolve(dashboard);
      if(path==='/templates')return Promise.resolve({templates});
      return Promise.resolve({operationId:'00000000-0000-4000-8000-000000000005'});
    });
    const distribution=(entries:{bucketId:string;amountCents:string}[],total:string,note='')=>['/distributions',{method:'POST',body:JSON.stringify({totalCents:total,entries,note,idempotencyKey:key})}] as const;
    async function typeShares(total:string,shares:Record<string,string>){
      fireEvent.change(await screen.findByLabelText('Totale da distribuire'),{target:{value:total}});
      fireEvent.click(screen.getByRole('button',{name:'%'}));
      for(const [name,value] of Object.entries(shares))fireEvent.change(screen.getByLabelText(`Percentuale per ${name}`),{target:{value}});
    }

    it('gives the cents left over by rounding to the first bucket, so the total is exact',async()=>{
      renderMove('distribuisci');
      await typeShares('0,10',{Risparmi:'33,33',Spese:'33,33','Fondo accantonamenti':'33,34'});
      fireEvent.click(screen.getByRole('button',{name:'Distribuisci €0,10'}));
      await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(...distribution([{bucketId:savings!.id,amountCents:'4'},{bucketId:spending!.id,amountCents:'3'},{bucketId:reserve!.id,amountCents:'3'}],'10')));
    });

    it('gives the leftover to the bucket the template marks',async()=>{
      withTemplates([{id:'t2',name:'Tre parti',mode:'percentage',items:[
        {bucketId:savings!.id,amountCents:null,percentageBasisPoints:3333},
        {bucketId:spending!.id,amountCents:null,percentageBasisPoints:3333},
        {bucketId:reserve!.id,amountCents:null,percentageBasisPoints:3334,receivesRemainder:true},
      ]}]);
      renderMove('distribuisci');
      fireEvent.change(await screen.findByLabelText('Totale da distribuire'),{target:{value:'0,10'}});
      fireEvent.click(await screen.findByRole('button',{name:'Tre parti'}));
      expect(screen.getByText(/€0,01 da arrotondamento vanno qui/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button',{name:'Distribuisci €0,10'}));
      await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(...distribution([{bucketId:savings!.id,amountCents:'3'},{bucketId:spending!.id,amountCents:'3'},{bucketId:reserve!.id,amountCents:'4'}],'10','Template: Tre parti')));
    });

    it('keeps the preview as editable amounts when switching from % to €',async()=>{
      renderMove('distribuisci');
      await typeShares('100',{Risparmi:'50',Spese:'30','Fondo accantonamenti':'20'});
      fireEvent.click(screen.getByRole('button',{name:'€'}));
      expect(screen.getByLabelText('Importo per Risparmi')).toHaveValue('50');
      expect(screen.getByLabelText('Importo per Spese')).toHaveValue('30');
      fireEvent.change(screen.getByLabelText('Importo per Spese'),{target:{value:'35'}});
      fireEvent.change(screen.getByLabelText('Importo per Fondo accantonamenti'),{target:{value:'15'}});
      fireEvent.click(screen.getByRole('button',{name:'Distribuisci €100,00'}));
      await waitFor(()=>expect(apiMock).toHaveBeenCalledWith(...distribution([{bucketId:savings!.id,amountCents:'5000'},{bucketId:spending!.id,amountCents:'3500'},{bucketId:reserve!.id,amountCents:'1500'}],'10000')));
    });

    it('lets a percentage template be saved only when it totals 100%, with the remainder bucket marked',async()=>{
      renderMove('distribuisci');
      await typeShares('100',{Risparmi:'50',Spese:'30'});
      expect(screen.getByRole('button',{name:'+ Template'})).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Percentuale per Fondo accantonamenti'),{target:{value:'20'}});
      fireEvent.click(screen.getByRole('button',{name:'+ Template'}));
      fireEvent.change(await screen.findByLabelText('Nome del template'),{target:{value:'50/30/20'}});
      fireEvent.click(screen.getByRole('button',{name:'Salva'}));
      await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/templates',{method:'POST',body:JSON.stringify({name:'50/30/20',mode:'percentage',items:[
        {bucketId:savings!.id,percentageBasisPoints:5000,receivesRemainder:true},
        {bucketId:spending!.id,percentageBasisPoints:3000},
        {bucketId:reserve!.id,percentageBasisPoints:2000},
      ]})}));
    });

    it('warns when a template uses a bucket that is no longer active',async()=>{
      withTemplates([{id:'t3',name:'Vecchio',mode:'percentage',items:[
        {bucketId:savings!.id,amountCents:null,percentageBasisPoints:6000},
        {bucketId:'00000000-0000-4000-8000-0000000000ff',bucketName:'Libretto chiuso',amountCents:null,percentageBasisPoints:4000},
      ]}]);
      renderMove('distribuisci');
      fireEvent.change(await screen.findByLabelText('Totale da distribuire'),{target:{value:'100'}});
      fireEvent.click(await screen.findByRole('button',{name:'Vecchio'}));
      expect(screen.getByRole('status')).toHaveTextContent('Libretto chiuso');
      expect(screen.getByRole('button',{name:'Distribuisci €100,00'})).toBeDisabled();
    });
  });

  it('keeps the distribution disabled until every euro is assigned',async()=>{
    renderMove('distribuisci');

    fireEvent.change(await screen.findByLabelText('Totale da distribuire'),{target:{value:'50'}});
    fireEvent.change(screen.getByLabelText('Importo per Spese'),{target:{value:'20'}});
    expect(screen.getByRole('button',{name:'Assegna €30,00'})).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'Distribuisci €50,00'})).toBeDisabled();
  });

  it('adds what is left to the bucket chosen, on top of its amount',async()=>{
    renderMove('distribuisci');
    fireEvent.change(await screen.findByLabelText('Totale da distribuire'),{target:{value:'50'}});
    fireEvent.change(screen.getByLabelText('Importo per Spese'),{target:{value:'20,50'}});

    fireEvent.click(screen.getByRole('button',{name:'Assegna €29,50'}));
    expect(screen.getByRole('status')).toHaveTextContent('Scegli il bucket');
    expect(screen.queryByLabelText('Importo per Spese')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Annulla'}));
    expect(screen.getByLabelText('Importo per Spese')).toHaveValue('20,50');

    fireEvent.click(screen.getByRole('button',{name:'Assegna €29,50'}));
    fireEvent.click(screen.getByRole('button',{name:'Metti €29,50 in Spese'}));
    expect(screen.getByLabelText('Importo per Spese')).toHaveValue('50');
    expect(screen.getByText('Rimanente €0,00')).toBeInTheDocument();
    const submit=screen.getByRole('button',{name:'Distribuisci €50,00'});
    expect(submit).toBeEnabled();
    await waitFor(()=>expect(submit).toHaveFocus());
    fireEvent.click(submit);
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/distributions',expect.objectContaining({method:'POST'})));
    expect(JSON.parse(apiMock.mock.calls.find(([path])=>path==='/distributions')![1].body)).toMatchObject({totalCents:'5000',entries:[{bucketId:buckets[1]!.id,amountCents:'5000'}]});
  });

  it('assigns the missing percentage too, and stops choosing with Esc or when the total changes',async()=>{
    renderMove('distribuisci');
    fireEvent.change(await screen.findByLabelText('Totale da distribuire'),{target:{value:'100,01'}});
    fireEvent.click(screen.getByRole('button',{name:'%'}));
    fireEvent.change(screen.getByLabelText('Percentuale per Spese'),{target:{value:'92,6'}});

    const start=()=>fireEvent.click(screen.getByRole('button',{name:/^Assegna 7,4/}));
    start();
    fireEvent.keyDown(screen.getByRole('button',{name:'Annulla'}),{key:'Escape'});
    expect(screen.queryByRole('button',{name:'Annulla'})).toBeNull();
    start();
    fireEvent.change(screen.getByLabelText('Totale da distribuire'),{target:{value:'200'}});
    expect(screen.queryByRole('button',{name:'Annulla'})).toBeNull();
    start();
    fireEvent.click(screen.getByRole('button',{name:/in Risparmi$/}));
    expect(screen.getByLabelText('Percentuale per Risparmi')).toHaveValue('7,4');
    expect(screen.getByRole('button',{name:'Distribuisci €200,00'})).toBeEnabled();
  });

  it('offers nothing to assign when the total is exceeded',async()=>{
    renderMove('distribuisci');
    fireEvent.change(await screen.findByLabelText('Totale da distribuire'),{target:{value:'10'}});
    fireEvent.change(screen.getByLabelText('Importo per Spese'),{target:{value:'20'}});
    expect(screen.queryByRole('button',{name:/^Assegna/})).toBeNull();
    expect(screen.getByText('Oltre €10,00')).toBeInTheDocument();
  });

  it('numbers selected buckets in click order and renumbers them after removal',async()=>{
    renderMove('ribilancia');

    fireEvent.click(await screen.findByRole('button',{name:'Seleziona Risparmi'}));
    fireEvent.click(screen.getByRole('button',{name:'Seleziona Spese'}));
    expect(screen.getByRole('button',{name:'Risparmi, ordine 1'})).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'Spese, ordine 2'})).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button',{name:'Risparmi, ordine 1'}));
    expect(screen.getByRole('button',{name:'Spese, ordine 1'})).toBeInTheDocument();
  });

  it('previews an ordered reduction, including buckets left unchanged',async()=>{
    renderMove('ribilancia');

    fireEvent.click(await screen.findByRole('button',{name:'Seleziona Spese'}));
    fireEvent.click(screen.getByRole('button',{name:'Seleziona Risparmi'}));
    fireEvent.change(screen.getByLabelText('Totale reale'),{target:{value:'120'}});

    expect(screen.getByText('Differenza −€30,00')).toBeInTheDocument();
    const preview=screen.getByLabelText('Anteprima ribilanciamento');
    expect(within(preview).getByText('Spese')).toBeInTheDocument();
    expect(within(preview).getByText('€50,00')).toBeInTheDocument();
    expect(within(preview).getByText('€20,00')).toBeInTheDocument();
    expect(within(preview).getByText('−€30,00')).toBeInTheDocument();
    expect(within(preview).queryByText('Risparmi')).not.toBeInTheDocument();
  });

  describe('protected buckets',()=>{
    const protect=(...names:string[])=>apiMock.mockImplementation((path:string)=>{
      if(path==='/dashboard')return Promise.resolve({...dashboard,buckets:buckets.map(bucket=>names.includes(bucket.name)?{...bucket,withdrawalProtected:true}:bucket)});
      return Promise.resolve({operationId:'00000000-0000-4000-8000-000000000005'});
    });

    it('asks before a transfer leaves a protected bucket and sends it only after the yes',async()=>{
      protect('Risparmi');
      renderMove('trasferisci');
      expect(await screen.findByRole('button',{name:'Da: Risparmi'})).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button',{name:'25%'}));
      fireEvent.click(screen.getByRole('button',{name:'Trasferisci €25,00'}));

      const dialog=await screen.findByRole('dialog',{name:'Bucket protetto'});
      expect(dialog).toHaveTextContent('Il bucket «Risparmi» è protetto. Vuoi davvero trasferire €25,00?');
      expect(apiMock).not.toHaveBeenCalledWith('/transfers',expect.anything());
      fireEvent.click(within(dialog).getByRole('button',{name:'Annulla'}));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(apiMock).not.toHaveBeenCalledWith('/transfers',expect.anything());

      fireEvent.click(screen.getByRole('button',{name:'Trasferisci €25,00'}));
      fireEvent.click(within(await screen.findByRole('dialog',{name:'Bucket protetto'})).getByRole('button',{name:'Sì, trasferisci'}));
      await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/transfers',{method:'POST',body:JSON.stringify({fromBucketId:buckets[0]!.id,toBucketId:buckets[1]!.id,amountCents:'2500',note:'',idempotencyKey:key})}));
    });

    it('does not ask when money goes into the protected bucket',async()=>{
      protect('Spese');
      renderMove('trasferisci');
      fireEvent.click(await screen.findByRole('button',{name:'25%'}));
      fireEvent.click(screen.getByRole('button',{name:'Trasferisci €25,00'}));
      await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/transfers',expect.anything()));
      expect(screen.queryByRole('dialog',{name:'Bucket protetto'})).not.toBeInTheDocument();
    });

    it('asks before a rebalance lowers a protected bucket',async()=>{
      protect('Spese');
      renderMove('ribilancia');
      fireEvent.click(await screen.findByRole('button',{name:'Seleziona Spese'}));
      fireEvent.click(screen.getByRole('button',{name:'Seleziona Risparmi'}));
      fireEvent.change(screen.getByLabelText('Totale reale'),{target:{value:'120'}});
      fireEvent.click(screen.getByRole('button',{name:'Ribilancia'}));
      const dialog=await screen.findByRole('dialog',{name:'Bucket protetto'});
      expect(dialog).toHaveTextContent('Il bucket «Spese» è protetto. Vuoi davvero togliere €30,00?');
      expect(apiMock).not.toHaveBeenCalledWith('/rebalances',expect.anything());
      fireEvent.click(within(dialog).getByRole('button',{name:'Sì, ribilancia'}));
      await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/rebalances',expect.anything()));
    });

    it('does not ask when a rebalance only credits',async()=>{
      protect('Spese');
      renderMove('ribilancia');
      fireEvent.click(await screen.findByRole('button',{name:'Seleziona Spese'}));
      fireEvent.click(screen.getByRole('button',{name:'Seleziona Risparmi'}));
      fireEvent.change(screen.getByLabelText('Totale reale'),{target:{value:'200'}});
      fireEvent.click(screen.getByRole('button',{name:'Ribilancia'}));
      await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/rebalances',expect.anything()));
      expect(screen.queryByRole('dialog',{name:'Bucket protetto'})).not.toBeInTheDocument();
    });
  });

  it('credits the first bucket and submits the real total in the chosen order',async()=>{
    renderMove('ribilancia');

    fireEvent.click(await screen.findByRole('button',{name:'Seleziona Spese'}));
    fireEvent.click(screen.getByRole('button',{name:'Seleziona Risparmi'}));
    fireEvent.change(screen.getByLabelText('Totale reale'),{target:{value:'200'}});
    expect(screen.getByText('Differenza +€50,00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Ribilancia'}));

    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith('/rebalances',{method:'POST',body:JSON.stringify({bucketIds:[buckets[1]!.id,buckets[0]!.id],targetTotalCents:'20000',idempotencyKey:key})}));
  });

  describe('first money',()=>{
    const withNew=(...names:string[])=>apiMock.mockImplementation((path:string)=>Promise.resolve(path==='/dashboard'?{...dashboard,buckets:buckets.map(bucket=>({...bucket,hasMovements:!names.includes(bucket.name)}))}:path==='/templates'?{templates:[{id:'t1',name:'Stipendio',mode:'percentage',items:[{bucketId:buckets[0]!.id,amountCents:null,percentageBasisPoints:3333},{bucketId:buckets[1]!.id,amountCents:null,percentageBasisPoints:6667}]}]}:{operationId:'op'}));
    const sent=(path:string)=>apiMock.mock.calls.filter(([url])=>url===path).map(([,request])=>JSON.parse(request.body));
    async function distribute(){
      renderMove('distribuisci');
      fireEvent.click(await screen.findByRole('button',{name:'Stipendio'}));
      fireEvent.change(screen.getByLabelText('Totale da distribuire'),{target:{value:'100'}});
      fireEvent.click(screen.getByRole('button',{name:'Distribuisci €100,00'}));
    }

    it('asks once when a distribution only reaches new buckets',async()=>{
      withNew('Risparmi','Spese');
      await distribute();
      fireEvent.click(within(await screen.findByRole('dialog',{name:'Primi soldi in 2 bucket'})).getByRole('button',{name:/^Li avevo già/}));
      expect(await screen.findByText('Home')).toBeInTheDocument();
      expect(sent('/distributions')).toEqual([expect.objectContaining({totalCents:'10000',countsAs:'none'})]);
    });

    it('does not ask when a salary also reaches a new bucket',async()=>{
      withNew('Risparmi');
      await distribute();
      expect(await screen.findByText('Home')).toBeInTheDocument();
      expect(sent('/distributions')[0]).not.toHaveProperty('countsAs');
    });

    it('asks when a rebalance credits a new bucket, never when money is only moved',async()=>{
      withNew('Risparmi','Spese');
      renderMove('ribilancia');
      fireEvent.click(await screen.findByRole('button',{name:'Seleziona Risparmi'}));
      fireEvent.change(screen.getByLabelText('Totale reale'),{target:{value:'150'}});
      fireEvent.click(screen.getByRole('button',{name:'Ribilancia'}));
      const dialog=await screen.findByRole('dialog',{name:'Primi soldi in Risparmi'});
      expect(dialog).toHaveTextContent('+€50,00');
      fireEvent.click(within(dialog).getByRole('button',{name:/^Sono soldi nuovi/}));
      expect(await screen.findByText('Home')).toBeInTheDocument();
      expect(sent('/rebalances')).toEqual([expect.objectContaining({countsAs:'income'})]);
    });
  });

  it('explains that an unchanged total cannot be rebalanced',async()=>{
    renderMove('ribilancia');

    fireEvent.click(await screen.findByRole('button',{name:'Seleziona Risparmi'}));
    fireEvent.change(screen.getByLabelText('Totale reale'),{target:{value:'100'}});

    expect(screen.getAllByText('Totale già allineato').length).toBeGreaterThan(0);
    expect(screen.getByRole('button',{name:'Totale già allineato'})).toBeDisabled();
  });
});

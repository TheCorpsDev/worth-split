import { beforeEach,describe,expect,it,vi } from 'vitest';
import type { Mailer } from '../src/services/mailer.js';
import { balanceReminderEmail,occurrence,occurrencesAround,reminderState,runBalanceReminders,updateReminderInput,withReminder } from '../src/services/balanceReminders.js';

const recipient={email:'anna@example.it',firstName:'Anna',locale:'it-IT' as const};
const now=new Date('2026-12-22T09:30:00.000Z');
const night=new Date('2026-12-22T02:30:00.000Z');

describe('reminder calendar',()=>{
  it('counts every occurrence from the start, so the end of the month does not drift',()=>{
    expect([0,1,2,3,4].map(k=>occurrence('2026-01-31',3,k))).toEqual(['2026-01-31','2026-04-30','2026-07-31','2026-10-31','2027-01-31']);
    expect(occurrence('2027-12-31',2,1)).toBe('2028-02-29');
    expect(occurrence('2026-11-15',1,2)).toBe('2027-01-15');
  });
  it('finds the latest occurrence up to today and the next one',()=>{
    expect(occurrencesAround('2026-10-10',3,'2026-10-09')).toEqual({current:null,next:'2026-10-10'});
    expect(occurrencesAround('2026-10-10',3,'2026-10-10')).toEqual({current:'2026-10-10',next:'2027-01-10'});
    expect(occurrencesAround('2026-10-10',3,'2027-01-09')).toEqual({current:'2026-10-10',next:'2027-01-10'});
    expect(occurrencesAround('2026-10-10',3,'2027-01-10')).toEqual({current:'2027-01-10',next:'2027-04-10'});
    // 30 April stands for the 31st.
    expect(occurrencesAround('2026-01-31',3,'2026-04-30').current).toBe('2026-04-30');
    expect(occurrencesAround('2020-02-29',12,'2026-03-01')).toEqual({current:'2026-02-28',next:'2027-02-28'});
  });
  it('is due until the balance is confirmed, and a late update does not move the calendar',()=>{
    const row=(balanceConfirmedOn:string|null)=>({reminderMonths:3,reminderStartOn:'2026-10-10',balanceConfirmedOn});
    expect(reminderState(row(null),'2026-10-09')).toEqual({everyMonths:3,nextOn:'2026-10-10',dueOn:null});
    expect(reminderState(row('2026-10-09'),'2026-10-20')).toEqual({everyMonths:3,nextOn:'2027-01-10',dueOn:'2026-10-10'});
    expect(reminderState(row('2026-10-10'),'2026-10-20')!.dueOn).toBeNull();
    expect(reminderState(row('2026-12-28'),'2026-12-30')).toEqual({everyMonths:3,nextOn:'2027-01-10',dueOn:null});
    expect(reminderState(row('2026-12-28'),'2027-01-10')!.dueOn).toBe('2027-01-10');
  });
  it('leaves only the computed reminder in the bucket sent to the client',()=>{
    expect(withReminder({id:'b',reminderMonths:null,reminderStartOn:null,balanceConfirmedOn:'2026-10-10'},'2026-12-22')).toEqual({id:'b',updateReminder:null});
  });
  it('accepts only whole calendars',()=>{
    expect(updateReminderInput.parse(undefined)).toBeUndefined();
    expect(updateReminderInput.parse(null)).toBeNull();
    expect(updateReminderInput.safeParse({everyMonths:3,startOn:'2027-01-10'}).success).toBe(true);
    for(const bad of [{everyMonths:5,startOn:'2027-01-10'},{everyMonths:3},{startOn:'2027-01-10'},{everyMonths:3,startOn:'2027-02-30'}])expect(updateReminderInput.safeParse(bad).success).toBe(false);
  });
});

describe('balance reminder e-mail',()=>{
  it('names one bucket in the subject, lists several, and never shows amounts',()=>{
    const one=balanceReminderEmail(recipient,['Fondo Cometa'],'https://app.example.it/');
    expect(one.subject).toContain('È ora di aggiornare Fondo Cometa');
    const two=balanceReminderEmail(recipient,['Fondo Cometa','<b>ETF</b>'],'https://app.example.it');
    expect(two.subject).toContain('2 bucket da aggiornare');
    expect(two.text).toContain('• Fondo Cometa');
    expect(two.html).toContain('&#60;b&#62;ETF&#60;/b&#62;');
    expect(two.text+two.html).not.toContain('€');
  });
});

describe('running the balance reminders',()=>{
  const sent:string[]=[];
  const mailer=(overrides:Partial<Mailer>={}):Mailer=>({enabled:true,send:async message=>{sent.push(message.subject)},...overrides});
  const row=(bucketId:string,extra:object={})=>({userId:'u1',...recipient,bucketId,name:bucketId,reminderMonths:3,reminderStartOn:'2026-12-01',balanceConfirmedOn:null,notifiedOn:null,...extra});
  const database=(rows:object[])=>{
    const query=vi.fn<(sql:string,params?:unknown[])=>Promise<{rows:unknown[]}>>(async sql=>({rows:sql.includes('FROM buckets b')?rows:[]}));
    return {query,marked:()=>query.mock.calls.filter(call=>call[0].includes('update_reminder_notified_on = $3')).map(call=>call[1])};
  };
  const run=(db:{query:unknown},options:{mailer?:Mailer;now?:Date}={})=>runBalanceReminders({db:db as never,mailer:options.mailer??mailer(),log:{error:vi.fn()} as never,appOrigin:'https://a.it',now:options.now??now});
  beforeEach(()=>{sent.length=0});

  it('sends one e-mail per user with the buckets still to announce',async()=>{
    const db=database([row('Cometa'),row('ETF'),row('Annunciato',{notifiedOn:'2026-12-01'}),row('Aggiornato',{balanceConfirmedOn:'2026-12-05'})]);
    await expect(run(db)).resolves.toBe(1);
    expect(sent).toEqual([expect.stringContaining('2 bucket da aggiornare')]);
    expect(db.marked()).toEqual([['Cometa','u1','2026-12-01'],['ETF','u1','2026-12-01']]);
  });
  it('does not mark the occurrence when delivery fails',async()=>{
    const db=database([row('Cometa')]);
    await expect(run(db,{mailer:mailer({send:async()=>{throw new Error('550')}})})).resolves.toBe(0);
    expect(db.marked()).toEqual([]);
  });
  it('stays quiet at night and without e-mail',async()=>{
    const db=database([row('Cometa')]);
    await expect(run(db,{now:night})).resolves.toBe(0);
    await expect(run(db,{mailer:mailer({enabled:false})})).resolves.toBe(0);
    expect(db.query).not.toHaveBeenCalled();
  });
});

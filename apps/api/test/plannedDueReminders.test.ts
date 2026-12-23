import { beforeEach,describe,expect,it,vi } from 'vitest';
import type { Mailer } from '../src/services/mailer.js';
import { DUE_WINDOW_DAYS,plannedDueEmail,romeDate,runPlannedDueReminders,type DueExpense } from '../src/services/plannedDueReminders.js';

const recipient={email:'anna@example.it',firstName:'Anna',locale:'it-IT' as const};
const now=new Date('2026-12-21T09:30:00.000Z'); // Monday 21 December, 10:30 in Italy
const night=new Date('2026-12-21T02:30:00.000Z');
const expense=(name:string,scheduledDate:string):DueExpense=>({plannedExpenseId:`id-${name}`,name,month:scheduledDate.slice(0,7),scheduledDate});
const log=()=>({error:vi.fn()}) as never;

describe('dates in Italy',()=>{
  it('uses the Italian calendar day, not the server one',()=>{
    expect(romeDate(new Date('2026-12-31T23:30:00.000Z'))).toBe('2027-01-01');
    expect(romeDate(new Date('2026-07-01T21:59:00.000Z'))).toBe('2026-07-01');
    expect(romeDate(new Date('2026-07-01T22:01:00.000Z'))).toBe('2026-07-02');
  });
  it('looks three days ahead',()=>{expect(DUE_WINDOW_DAYS).toBe(3)});
});

describe('due-date e-mail',()=>{
  it('lists names and days, never amounts',()=>{
    const mail=plannedDueEmail(recipient,[expense('Affitto','2026-12-21'),expense('Assicurazione auto','2026-12-24')],'https://app.example.it/',now);
    expect(mail.subject).toContain('2 spese in scadenza');
    expect(mail.text).toContain('Ciao Anna,');
    expect(mail.text).toContain('• Affitto — oggi');
    expect(mail.text).toContain('• Assicurazione auto — giovedì 24 dicembre');
    expect(mail.text+mail.html).not.toContain('€');
    expect(mail.html).not.toContain('Se il pulsante non funziona');
    expect(mail.text).toContain('Impostazioni → Notifiche');
  });
  it('uses the singular for one expense and escapes names in the HTML',()=>{
    const mail=plannedDueEmail(recipient,[expense('<b>Gas</b>','2026-12-22')],'https://app.example.it',now);
    expect(mail.subject).toContain('Una spesa in scadenza');
    expect(mail.html).toContain('&#60;b&#62;Gas&#60;/b&#62;');
    expect(mail.html).not.toContain('<b>Gas</b>');
  });
});

describe('running the due-date reminders',()=>{
  const sent:string[]=[];
  const mailer=(overrides:Partial<Mailer>={}):Mailer=>({enabled:true,send:async message=>{sent.push(message.to)},...overrides});
  const database=()=>{
    const query=vi.fn<(sql:string,params?:unknown[])=>Promise<{rows:unknown[]}>>(async sql=>{
      if(sql.includes('FROM users u'))return {rows:[{userId:'u1',...recipient}]};
      if(sql.includes('FROM planned_expenses p'))return {rows:[{id:'p1',name:'Affitto',frequency:'monthly',dueRule:'exact',dueDay:22,dueDate:null,startMonth:'2026-01',durationMonths:null,occurrenceDueDate:null}]};
      return {rows:[]};
    });
    return {query,notices:()=>query.mock.calls.filter(call=>call[0].includes('INSERT INTO planned_expense_due_notices'))};
  };
  beforeEach(()=>{sent.length=0});

  it('sends one e-mail and records which expenses it announced',async()=>{
    const db=database();
    await expect(runPlannedDueReminders({db:db as never,mailer:mailer(),log:log(),appOrigin:'https://a.it',now})).resolves.toBe(1);
    expect(sent).toEqual(['anna@example.it']);
    expect(db.notices()).toHaveLength(1);
    expect(db.notices()[0]![1]).toEqual(['p1','u1','2026-12-01']);
  });
  it('stays quiet at night and without e-mail',async()=>{
    const db=database();
    await expect(runPlannedDueReminders({db:db as never,mailer:mailer(),log:log(),appOrigin:'https://a.it',now:night})).resolves.toBe(0);
    await expect(runPlannedDueReminders({db:db as never,mailer:mailer({enabled:false}),log:log(),appOrigin:'https://a.it',now})).resolves.toBe(0);
    expect(db.query).not.toHaveBeenCalled();
  });
  it('does not record the expenses when delivery fails',async()=>{
    const db=database();
    const failing=mailer({send:async()=>{throw new Error('550 anna@example.it')}});
    await expect(runPlannedDueReminders({db:db as never,mailer:failing,log:log(),appOrigin:'https://a.it',now})).resolves.toBe(0);
    expect(db.notices()).toHaveLength(0);
  });
});

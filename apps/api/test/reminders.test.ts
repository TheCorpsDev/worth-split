import { beforeEach,describe,expect,it,vi } from 'vitest';
import type { Mailer } from '../src/services/mailer.js';
import { inviteEmail,setEmailBrandOrigin } from '../src/services/passwordLinks.js';
import { findStaleReminderRecipients,runStaleReminders,staleReminderEmail,STALE_DAYS } from '../src/services/reminders.js';

const recipient={userId:'00000000-0000-4000-8000-000000000002',email:'anna@example.it',firstName:'Anna'};
// 10:30 and 03:30 in Italy (winter time, UTC+1).
const daytime=new Date('2026-12-21T09:30:00.000Z');
const night=new Date('2026-12-21T02:30:00.000Z');
const log=()=>({error:vi.fn(),info:vi.fn(),warn:vi.fn()}) as never;

describe('stale reminder e-mail',()=>{
  it('greets by name, links to the app and never carries amounts',()=>{
    const mail=staleReminderEmail(recipient,'https://app.example.it/');
    expect(mail.to).toBe('anna@example.it');
    expect(mail.text).toContain('Ciao Anna,');
    expect(mail.text).toContain('Apri Worth Split: https://app.example.it');
    expect(mail.text).toContain('Impostazioni → Notifiche');
    expect(mail.text+mail.html+mail.subject).not.toContain('€');
    expect(mail.html).toContain('href="https://app.example.it"');
  });
  it('shows the app wordmark as header, and no spare link under the button',()=>{
    setEmailBrandOrigin('https://app.example.it/');
    try{
      const mail=staleReminderEmail(recipient,'https://app.example.it');
      expect(mail.html).toContain('<img src="https://app.example.it/branding/email-wordmark.png"');
      expect(mail.html).toContain('alt="WorthSplit"');
      expect(mail.html).not.toContain('Se il pulsante non funziona');
      // Links that carry a token keep the text fallback.
      expect(inviteEmail(recipient,'https://app.example.it/reimposta-password#token=abc').html).toContain('Se il pulsante non funziona');
    }finally{setEmailBrandOrigin(undefined)}
  });
  it('falls back to the name alone when the public address is unknown',()=>{
    const mail=staleReminderEmail(recipient,'https://app.example.it');
    expect(mail.html).not.toContain('<img');
    expect(mail.html).toContain('>WorthSplit<');
  });
  it('works without a first name',()=>{
    expect(staleReminderEmail({...recipient,firstName:null},'https://app.example.it').text).toContain('Ciao,');
  });
});

describe('finding who is due',()=>{
  it('asks for users idle for 7 days, counting movements, bank checks and earlier reminders',async()=>{
    const query=vi.fn().mockResolvedValue({rows:[recipient]});
    await expect(findStaleReminderRecipients({query} as never,daytime)).resolves.toEqual([recipient]);
    const [sql,params]=query.mock.calls[0]!;
    expect(params).toEqual([daytime.toISOString(),STALE_DAYS,50]);
    for(const fragment of ['notify_stale_reminder','is_active','must_change_password','operations','institution_checks','stale_reminder_sent_at'])expect(sql).toContain(fragment);
  });
});

describe('running the reminders',()=>{
  const sent:string[]=[];
  const mailer=(overrides:Partial<Mailer>={}):Mailer=>({enabled:true,send:async message=>{sent.push(message.to)},...overrides});
  const db=()=>{
    const query=vi.fn<(sql:string,params?:unknown[])=>Promise<{rows:unknown[]}>>(async sql=>sql.startsWith('SELECT')?{rows:[recipient]}:{rows:[]});
    return {query,marked:()=>query.mock.calls.filter(call=>String(call[0]).startsWith('UPDATE'))};
  };
  beforeEach(()=>{sent.length=0});

  it('sends the e-mail and remembers when',async()=>{
    const database=db();
    await expect(runStaleReminders({db:database as never,mailer:mailer(),log:log(),appOrigin:'https://app.example.it',now:daytime})).resolves.toBe(1);
    expect(sent).toEqual(['anna@example.it']);
    expect(database.marked()).toHaveLength(1);
    expect(database.marked()[0]![1]).toEqual([recipient.userId,daytime.toISOString()]);
  });

  it('stays quiet at night and when e-mail is not configured',async()=>{
    const database=db();
    await expect(runStaleReminders({db:database as never,mailer:mailer(),log:log(),appOrigin:'https://a.it',now:night})).resolves.toBe(0);
    await expect(runStaleReminders({db:database as never,mailer:mailer({enabled:false}),log:log(),appOrigin:'https://a.it',now:daytime})).resolves.toBe(0);
    expect(database.query).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it('does not mark a reminder as sent when delivery fails, and does not log the error text',async()=>{
    const database=db();
    const logger=log();
    const failing=mailer({send:async()=>{throw new Error('550 anna@example.it rejected')}});
    await expect(runStaleReminders({db:database as never,mailer:failing,log:logger,appOrigin:'https://a.it',now:daytime})).resolves.toBe(0);
    expect(database.marked()).toHaveLength(0);
    expect(JSON.stringify((logger as unknown as {error:{mock:{calls:unknown[]}}}).error.mock.calls)).not.toContain('anna@example.it');
  });
});

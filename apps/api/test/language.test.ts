import { describe,expect,it } from 'vitest';
import { emailTexts } from '../src/i18n/emails.js';
import { bilingual,locales,type Locale } from '../src/i18n/locale.js';
import { movementsCsv } from '../src/services/csvExport.js';
import { balanceReminderEmail } from '../src/services/balanceReminders.js';
import type { MailMessage } from '../src/services/mailer.js';
import { emailChangedEmail,inviteEmail,passwordChangedEmail,passwordLink,resetEmail } from '../src/services/passwordLinks.js';
import { plannedDueEmail } from '../src/services/plannedDueReminders.js';
import { staleReminderEmail } from '../src/services/reminders.js';

const origin='https://worth.example.it';
const when=new Date('2026-12-23T09:30:00.000Z');
const url=passwordLink(origin,'abc','en-GB');
const expense=(name:string,scheduledDate:string)=>({plannedExpenseId:'1',name,month:'2026-12',scheduledDate});
/** Ogni email che il server sa mandare, al singolare e al plurale. */
const everyEmail=(locale:Locale):MailMessage[]=>{
  const to={email:'pippo@example.it',firstName:'Pippo',locale};
  return [
    inviteEmail(to,url),resetEmail(to,url),emailChangedEmail(to,when),passwordChangedEmail(to,'user',when),passwordChangedEmail(to,'admin',when),
    staleReminderEmail(to,origin),
    plannedDueEmail(to,[expense('Mutuo','2026-12-23')],origin,when),plannedDueEmail(to,[expense('Mutuo','2026-12-23'),expense('Palestra','2026-12-24')],origin,when),
    balanceReminderEmail(to,['Vacanze'],origin),balanceReminderEmail(to,['Vacanze','Pensione'],origin),
  ];
};

describe('language of the e-mails',()=>{
  it('writes every e-mail in the language of who receives it',()=>{
    expect(everyEmail('it-IT').map(message=>message.subject)).toEqual([
      'Il tuo account è pronto — Worth Split','Reimposta la password — Worth Split','Email di accesso modificata — Worth Split','Password modificata — Worth Split','Password modificata — Worth Split',
      'Ricordati di aggiornare i tuoi bucket — Worth Split','Una spesa in scadenza — Worth Split','2 spese in scadenza — Worth Split','È ora di aggiornare Vacanze — Worth Split','2 bucket da aggiornare — Worth Split',
    ]);
    expect(everyEmail('en-GB').map(message=>message.subject)).toEqual([
      'Your account is ready — Worth Split','Reset your password — Worth Split','Sign-in e-mail changed — Worth Split','Password changed — Worth Split','Password changed — Worth Split',
      'Remember to update your buckets — Worth Split','An expense is due soon — Worth Split','2 expenses due soon — Worth Split','Time to update Vacanze — Worth Split','2 buckets to update — Worth Split',
    ]);
  });

  it('leaves no Italian in the English ones, page language included',()=>{
    for(const message of everyEmail('en-GB')){
      expect(message.text).toMatch(/^Hi Pippo,/);
      expect(message.html).toContain('<html lang="en">');
      const words=message.html.replaceAll(/<[^>]+>/g,' ').replaceAll(/https?:\S+/g,' ');
      expect(words,message.subject).not.toMatch(/[àèéìòù«»]|\b(il|la|di|del|della|per|che|non|oggi|dicembre|giovedì|Impostazioni|Notifiche|Apri|Ciao)\b/);
    }
    for(const message of everyEmail('it-IT')){
      expect(message.text).toMatch(/^Ciao Pippo,/);
      expect(message.html).toContain('<html lang="it">');
    }
  });

  it('writes days and times in the same language, on the Italian clock',()=>{
    const [english,italian]=(['en-GB','it-IT'] as const).map(everyEmail) as [MailMessage[],MailMessage[]];
    expect(italian[3]!.text).toContain('Il 23 dicembre 2026 alle ore 10:30 la password');
    expect(english[3]!.text).toContain('On 23 December 2026 at 10:30, the password');
    expect(italian[7]!.text).toContain('• Mutuo — oggi\n\n• Palestra — giovedì 24 dicembre');
    expect(english[7]!.text).toContain('• Mutuo — today\n\n• Palestra — Thursday 24 December');
  });

  it('tells the password page which language to use, and keeps the Italian link as it was',()=>{
    expect(passwordLink(`${origin}/`,'abc','en-GB')).toBe('https://worth.example.it/reimposta-password#token=abc&lang=en');
    expect(passwordLink(origin,'abc','it-IT')).toBe('https://worth.example.it/reimposta-password#token=abc');
  });
});

describe('language of the CSV',()=>{
  const row={day:'21/12/2026',time:'10:30',kind:'transfer',bucketName:'Vacanze',amountCents:'-125050',balanceAfterCents:'1725000',note:null};
  it('translates the words and keeps separators and numbers for Italian spreadsheets',()=>{
    expect(movementsCsv([row],'it-IT')).toBe('\uFEFFData;Ora;Tipo;Bucket;Importo;Saldo dopo;Nota\r\n21/12/2026;10:30;Trasferimento;Vacanze;-1250,50;17250,00;\r\n');
    expect(movementsCsv([row],'en-GB')).toBe('\uFEFFDate;Time;Type;Bucket;Amount;Balance after;Note\r\n21/12/2026;10:30;Transfer;Vacanze;-1250,50;17250,00;\r\n');
  });
});

describe('texts in two languages',()=>{
  it('refuses at compile time a key that is missing, or one too many',()=>{
    // @ts-expect-error manca la seconda chiave in inglese
    bilingual({it:{one:'uno',two:'due'},en:{one:'one'}});
    // @ts-expect-error c'è una chiave che in italiano non esiste
    bilingual({it:{one:'uno'},en:{one:'one',two:'two'}});
    expect(locales.map(locale=>emailTexts(locale).openApp)).toEqual(['Apri Worth Split','Open Worth Split']);
  });
});

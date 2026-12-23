// @vitest-environment jsdom

import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { applyLanguage,currentLocale,dateFormat,groupDigits,installLanguage,numberFormat } from './language';

const browser=(...languages:string[])=>vi.spyOn(window.navigator,'languages','get').mockReturnValue(languages);
const open=(address:string)=>window.history.replaceState(null,'',address);

describe('language of the app',()=>{
  beforeEach(()=>{window.localStorage.clear();open('/login')});
  afterEach(()=>{vi.restoreAllMocks();window.localStorage.clear();open('/');applyLanguage('it-IT',{remember:false})});

  it('follows the browser on a device that has never been used',()=>{
    const expected:[string[],string][]=[[['it-IT','en-US'],'it-IT'],[['it'],'it-IT'],[['it-CH'],'it-IT'],[['en-US','it-IT'],'en-GB'],[['de-DE'],'en-GB'],[['ita-x'],'en-GB'],[[''],'en-GB']];
    for(const [languages,locale] of expected){
      browser(...languages);
      installLanguage();
      expect(currentLocale(),languages.join()).toBe(locale);
    }
    // È solo un'ipotesi: non deve restare quando si saprà la scelta vera.
    expect(window.localStorage.length).toBe(0);
  });

  it('remembers the last account on this device, whatever the browser says',()=>{
    browser('en-GB');
    applyLanguage('it-IT');
    installLanguage();
    expect(currentLocale()).toBe('it-IT');
    expect(document.documentElement.lang).toBe('it');
    applyLanguage('en-GB');
    expect(document.documentElement.lang).toBe('en');
  });

  it('reads the language of an e-mail link, and takes one without for Italian',()=>{
    browser('it-IT');
    open('/reimposta-password#token=abc&lang=en');
    installLanguage();
    expect(currentLocale()).toBe('en-GB');
    browser('en-GB');
    open('/reimposta-password#token=abc');
    installLanguage();
    expect(currentLocale()).toBe('it-IT');
  });

  it('works without storage',()=>{
    vi.spyOn(Storage.prototype,'getItem').mockImplementation(()=>{throw new Error('blocked')});
    vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('blocked')});
    browser('en-GB');
    installLanguage();
    expect(currentLocale()).toBe('en-GB');
    applyLanguage('it-IT');
    expect(currentLocale()).toBe('it-IT');
  });

  it('formats created once follow the language of the moment',()=>{
    const day=dateFormat({day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
    const number=numberFormat({minimumFractionDigits:1});
    const date=new Date('2026-12-23T12:00:00Z');
    expect([day.format(date),number.format(12345.5),groupDigits('1234567')]).toEqual(['23 dicembre 2026','12.345,5','1.234.567']);
    applyLanguage('en-GB');
    expect([day.format(date),number.format(12345.5),groupDigits('1234567')]).toEqual(['23 December 2026','12,345.5','1,234,567']);
  });
});

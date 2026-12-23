import { dictionary } from './dictionary';

/** La conferma prima di eliminare un bucket, con nome e saldo in evidenza dentro la frase. */
export const deletion=dictionary({
  it:{
    about:(name:string)=><>Stai per eliminare <strong>{name}</strong> dalla dashboard.</>,
    notEmpty:(balance:string)=><>Il bucket contiene ancora <strong>{balance}</strong>. Trasferisci o sottrai tutto il saldo prima di eliminarlo.</>,
    keepsHistory:'Il bucket non sarà più utilizzabile, ma le operazioni già registrate resteranno nello storico.',
    mustBeZero:(zero:string)=>`Il saldo deve essere pari a ${zero}.`,
  },
  en:{
    about:name=><>You are about to delete <strong>{name}</strong> from the dashboard.</>,
    notEmpty:balance=><>The bucket still holds <strong>{balance}</strong>. Transfer or subtract the whole balance before deleting it.</>,
    keepsHistory:'You will no longer be able to use the bucket, but the operations already recorded stay in the history.',
    mustBeZero:zero=>`The balance must be ${zero}.`,
  },
});

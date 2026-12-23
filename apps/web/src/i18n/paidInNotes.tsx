import { dictionary } from './dictionary';

/** La spiegazione di «versato» e «valore», con la parola spiegata in evidenza. */
export const paidInNotes=dictionary({
  it:{
    paidIn:<><strong>Versato</strong> è il saldo del bucket, cioè i soldi che ci hai messo. È quello che conta nel patrimonio.</>,
    value:<><strong>Valore</strong> è quanto varrebbe oggi. Serve solo a vedere quanto guadagni o perdi: non cambia il saldo.</>,
  },
  en:{
    paidIn:<><strong>Paid in</strong> is the balance of the bucket: the money you put into it. It is what counts towards your net worth.</>,
    value:<><strong>Value</strong> is what it would be worth today. It only shows how much you gain or lose: it doesn’t change the balance.</>,
  },
});

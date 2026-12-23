import { dictionary } from './dictionary';

/** La spiegazione di «versato», «valore» e del guadagno in alto, con la parola spiegata in evidenza. */
export const paidInNotes=dictionary({
  it:{
    paidIn:<><strong>Versato</strong> è il saldo del bucket, cioè i soldi che ci hai messo. È quello che conta nel patrimonio.</>,
    value:<><strong>Valore</strong> è quanto varrebbe oggi. Serve solo a vedere quanto guadagni o perdi: non cambia il saldo.</>,
    total:(gain:string,percent:string|null)=><>In alto vedi <strong>valore meno versato</strong>: <span className="figure">{gain}</span>{percent&&`, pari a ${percent} del versato`}.</>,
    cashback:<>Il <strong>cashback</strong> conta in alto ma non nei singoli titoli. Per questo il totale può essere più alto che nell’app con cui investi.</>,
    balance:<><strong>Versato</strong> è il saldo del bucket, cioè i soldi che ci hai messo. Se comprende già dei guadagni, correggilo con Imposta.</>,
  },
  en:{
    paidIn:<><strong>Paid in</strong> is the balance of the bucket: the money you put into it. It is what counts towards your net worth.</>,
    value:<><strong>Value</strong> is what it would be worth today. It only shows how much you gain or lose: it doesn’t change the balance.</>,
    total:(gain,percent)=><>At the top you see <strong>value minus paid in</strong>: <span className="figure">{gain}</span>{percent&&`, or ${percent} of the money paid in`}.</>,
    cashback:<><strong>Cashback</strong> counts at the top but not in each security. That is why the total can be higher than in the app you invest with.</>,
    balance:<><strong>Paid in</strong> is the balance of the bucket: the money you put into it. If it already includes gains, correct it with Set.</>,
  },
});

import { dictionary } from './dictionary';

/** Errori spiegati dalle librerie, quando il codice del server non basta o non c'è. */
export const errors=dictionary({
  it:{
    invalidAmount:'Inserisci un importo valido',
    imageUnsupported:'Il browser non può elaborare l’immagine.',
    imageTooHeavy:'L’immagine è troppo pesante.',
    notAnImage:'Scegli un file immagine.',
    imageUnreadable:'Non riesco ad aprire questa immagine. Provane un’altra, in formato JPG o PNG.',
    backupPasswordShort:'La password deve contenere almeno 12 caratteri.',
    backupInvalid:'Formato cifrato non valido.',
    exportTooLarge:'Sono troppi movimenti per un solo file: scegli un periodo più breve.',
    exportFailed:'Esportazione non riuscita. Riprova.',
  },
  en:{
    invalidAmount:'Enter a valid amount',
    imageUnsupported:'Your browser can’t process this image.',
    imageTooHeavy:'The image is too large.',
    notAnImage:'Choose an image file.',
    imageUnreadable:'This image can’t be opened. Try another one, as JPG or PNG.',
    backupPasswordShort:'The password must be at least 12 characters long.',
    backupInvalid:'The encrypted file is not valid.',
    exportTooLarge:'Too many operations for one file: choose a shorter period.',
    exportFailed:'Export failed. Try again.',
  },
});

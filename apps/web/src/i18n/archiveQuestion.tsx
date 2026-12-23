import { dictionary } from './dictionary';

/** Le domande prima di archiviare o eliminare, con il nome in evidenza dentro la frase. */
export const archiveQuestion=dictionary({
  it:{
    archive:(name:string)=><>Vuoi archiviare <strong>{name}</strong>?</>,
    delete:(name:string)=><>Eliminare definitivamente <strong>{name}</strong>?</>,
  },
  en:{
    archive:name=><>Do you want to archive <strong>{name}</strong>?</>,
    delete:name=><>Delete <strong>{name}</strong> permanently?</>,
  },
});

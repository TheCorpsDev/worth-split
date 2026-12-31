import { dateFormat } from './language';

const fullDay=dateFormat({day:'numeric',month:'long',year:'numeric'});
/** Il server dice già quale giorno italiano era: a mezzogiorno resta lo stesso ovunque. */
export const dayInText=(day:string)=>fullDay.format(new Date(`${day}T12:00:00`));

import type { BucketType } from '../types';

/** Bucket types in the order the editor shows them (the grid reads four per row). */
export const bucketTypes:BucketType[]=['spending','saving','goal','investment','pension','cash','other'];

/** Plural form, for the type picker and chips. */
export const bucketTypeLabels:Record<BucketType,string>={spending:'Spese',saving:'Risparmio',goal:'Obiettivo',investment:'Investimento',pension:'Fondo pensione',cash:'Contanti',other:'Altro'};

/** Defaults for a new bucket of each type; the colour follows the type until one is picked. */
export const bucketTypeDefaults:Record<BucketType,{icon:string;color:string}>={
  spending:{icon:'💳',color:'#F27A65'},
  saving:{icon:'💰',color:'#8B7CF6'},
  goal:{icon:'🎯',color:'#EA6F9A'},
  investment:{icon:'📈',color:'#3AAED8'},
  pension:{icon:'🏖️',color:'#46B7A7'},
  cash:{icon:'💶',color:'#46C987'},
  other:{icon:'✨',color:'#E6A44A'},
};

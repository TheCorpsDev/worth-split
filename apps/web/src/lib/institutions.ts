import type { Bucket,Institution,ProductType } from '../types';

export const productTypeLabels:Record<ProductType,string>={
  current_account:'Conto corrente',
  savings_account:'Conto risparmio',
  deposit_account:'Conto deposito',
  postal_savings:'Libretto postale',
  investment_account:'Conto titoli',
  pension_fund:'Fondo pensione',
  prepaid_card:'Carta prepagata',
  cash:'Contanti',
  other:'Altro',
};
export const productTypes=Object.keys(productTypeLabels) as ProductType[];

type Placement=Pick<Bucket,'institution'|'productType'|'accountReference'>;

/** "Poste Italiane · Libretto postale · …1234", or null when nothing is known. */
export function placementLabel(bucket:Placement):string|null{
  const parts=[bucket.institution,bucket.productType?productTypeLabels[bucket.productType]:null,bucket.accountReference].filter(Boolean);
  return parts.length?parts.join(' · '):null;
}

/** Institutions already used, to suggest them when typing a new one. */
export function knownInstitutions(buckets:Pick<Bucket,'institution'>[]):string[]{
  return [...new Set(buckets.map(bucket=>bucket.institution).filter((name):name is string=>Boolean(name)))].sort((a,b)=>a.localeCompare(b,'it'));
}

export type InstitutionGroup={institution:Institution;buckets:Bucket[]};

/**
 * Pairs each institution (sums and comparison come from the API) with its
 * buckets, and returns the buckets that have no institution apart.
 */
export function groupByInstitution(institutions:Institution[],buckets:Bucket[]):{groups:InstitutionGroup[];unassigned:Bucket[]}{
  const byId=new Map(buckets.map(bucket=>[bucket.id,bucket]));
  const groups=institutions.map(institution=>({
    institution,
    buckets:institution.bucketIds.map(id=>byId.get(id)).filter((bucket):bucket is Bucket=>Boolean(bucket)),
  }));
  return {groups,unassigned:buckets.filter(bucket=>!bucket.institution)};
}

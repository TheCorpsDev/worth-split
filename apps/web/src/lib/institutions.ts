import { labels } from '../i18n/labels';
import type { Bucket,Institution,ProductType } from '../types';

export const productTypes:ProductType[]=['current_account','savings_account','deposit_account','postal_savings','investment_account','pension_fund','prepaid_card','cash','other'];

type Placement=Pick<Bucket,'institution'|'productType'|'accountReference'>;

/** Institution, product and reference that are known, in this order. */
export function placementParts(bucket:Placement):string[]{
  return [bucket.institution,bucket.productType?labels.productType[bucket.productType]:null,bucket.accountReference].filter((part):part is string=>Boolean(part));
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

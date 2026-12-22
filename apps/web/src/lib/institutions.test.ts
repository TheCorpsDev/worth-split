import { describe,expect,it } from 'vitest';
import type { Bucket,Institution } from '../types';
import { groupByInstitution,knownInstitutions,placementParts } from './institutions';

const bucket=(id:string,extra:Partial<Bucket>={}):Bucket=>({id,name:id,type:'saving',balanceCents:'0',monthlyChangeCents:'0',currency:'EUR',icon:'x',color:'#8B7CF6',monthlyTargetCents:null,sortOrder:0,includeInTotal:true,...extra});
const institution=(name:string,bucketIds:string[]):Institution=>({name,balanceCents:'0',bucketCount:bucketIds.length,bucketIds,actualBalanceCents:null,checkedAt:null,differenceCents:null});

describe('placementParts',()=>{
  it('joins what is known and is empty otherwise',()=>{
    expect(placementParts({institution:'Poste',productType:'postal_savings',accountReference:'…1234'})).toEqual(['Poste','Libretto postale','…1234']);
    expect(placementParts({institution:'Fineco'})).toEqual(['Fineco']);
    expect(placementParts({institution:null,productType:null,accountReference:null})).toEqual([]);
  });
});

describe('knownInstitutions',()=>{
  it('lists each name once, sorted',()=>{
    expect(knownInstitutions([bucket('a',{institution:'Poste'}),bucket('b',{institution:'Fineco'}),bucket('c',{institution:'Poste'}),bucket('d')])).toEqual(['Fineco','Poste']);
  });
});

describe('groupByInstitution',()=>{
  it('keeps the order of the API and sets buckets without institution apart',()=>{
    const buckets=[bucket('a',{institution:'Poste'}),bucket('b',{institution:'Poste'}),bucket('c'),bucket('d',{institution:'Fineco'})];
    const {groups,unassigned}=groupByInstitution([institution('Poste',['a','b']),institution('Fineco',['d'])],buckets);
    expect(groups.map(group=>[group.institution.name,group.buckets.map(item=>item.id)])).toEqual([['Poste',['a','b']],['Fineco',['d']]]);
    expect(unassigned.map(item=>item.id)).toEqual(['c']);
  });

  it('ignores a bucket id the dashboard does not know yet',()=>{
    expect(groupByInstitution([institution('Poste',['gone','a'])],[bucket('a',{institution:'Poste'})]).groups[0]?.buckets.map(item=>item.id)).toEqual(['a']);
  });
});

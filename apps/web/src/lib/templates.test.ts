import { describe,expect,it } from 'vitest';
import { basisPointsToInput,percentageToBasisPoints,remainderTarget,splitByPercentage,unavailableBuckets,type DistributionTemplate } from './templates';

const shares=(...points:number[])=>points.map((basisPoints,index)=>({id:`b${index+1}`,basisPoints}));
const sum=(parts:Map<string,bigint>)=>[...parts.values()].reduce((total,value)=>total+value,0n);

describe('splitByPercentage',()=>{
  it('splits 50/30/20 exactly when the amount divides evenly',()=>{
    const parts=splitByPercentage(200000n,shares(5000,3000,2000));
    expect([...parts.values()]).toEqual([100000n,60000n,40000n]);
  });

  it('gives the cents left over by rounding to the first bucket by default',()=>{
    // 33,33% three times of €100.00 leaves one cent: 3333 each rounds down to 3333 cents.
    const parts=splitByPercentage(10000n,shares(3333,3333,3334));
    expect(sum(parts)).toBe(10000n);
    expect(parts.get('b1')).toBe(3333n);
    expect(parts.get('b3')).toBe(3334n);
    // 1/3 each of €0.10 → 3 cents each, one cent left for the first.
    const thirds=splitByPercentage(10n,[{id:'a',basisPoints:3333},{id:'b',basisPoints:3333},{id:'c',basisPoints:3334}]);
    expect(sum(thirds)).toBe(10n);
    expect(thirds.get('a')).toBe(4n);
  });

  it('gives the leftover to the chosen bucket instead',()=>{
    const parts=splitByPercentage(10n,[{id:'a',basisPoints:3333},{id:'b',basisPoints:3333},{id:'c',basisPoints:3334}],'c');
    expect(parts.get('c')).toBe(4n);
    expect(parts.get('a')).toBe(3n);
    expect(sum(parts)).toBe(10n);
  });

  it('falls back to the first bucket with a share when the chosen one has none',()=>{
    const parts=splitByPercentage(1001n,[{id:'a',basisPoints:0},{id:'b',basisPoints:5000},{id:'c',basisPoints:5000}],'a');
    expect(parts.get('a')).toBe(0n);
    expect(sum(parts)).toBe(1001n);
    expect(parts.get('b')).toBe(501n);
  });

  it('always adds up to the amount, for any amount and any split totalling 100%',()=>{
    const splits=[[5000,3000,2000],[3333,3333,3334],[1,9999],[2500,2500,2500,2500],[10000],[1234,4321,4445],[7,13,9980]];
    for(const points of splits)for(let cents=0n;cents<=2500n;cents+=1n){
      const parts=splitByPercentage(cents,shares(...points));
      expect(sum(parts)).toBe(cents);
      for(const value of parts.values())expect(value>=0n).toBe(true);
    }
    // and for very large amounts, beyond what a number can hold exactly
    const huge=splitByPercentage(9007199254740993123n,shares(3333,3333,3334));
    expect(sum(huge)).toBe(9007199254740993123n);
  });

  it('adds nothing while the percentages are below or above 100%',()=>{
    expect(sum(splitByPercentage(10000n,shares(5000,3000)))).toBe(8000n);
    expect(sum(splitByPercentage(10001n,shares(5000,3000)))).toBe(8000n);
    expect(sum(splitByPercentage(10000n,shares(6000,5000)))).toBe(11000n);
  });

  it('works with a zero amount and with no shares',()=>{
    expect(sum(splitByPercentage(0n,shares(5000,5000)))).toBe(0n);
    expect(splitByPercentage(500n,[]).size).toBe(0);
  });
});

describe('remainderTarget',()=>{
  it('picks the chosen bucket, otherwise the first with a share, otherwise nothing',()=>{
    expect(remainderTarget(shares(0,4000,6000),'b3')).toBe('b3');
    expect(remainderTarget(shares(0,4000,6000),'b1')).toBe('b2');
    expect(remainderTarget(shares(0,4000,6000),null)).toBe('b2');
    expect(remainderTarget(shares(0,0))).toBeNull();
  });
});

describe('percentage input',()=>{
  it('reads Italian decimals into basis points and back, without floating point',()=>{
    expect(percentageToBasisPoints('33,33')).toBe(3333);
    expect(percentageToBasisPoints('33.3')).toBe(3330);
    expect(percentageToBasisPoints('50')).toBe(5000);
    expect(percentageToBasisPoints('abc')).toBe(0);
    expect(basisPointsToInput(3333)).toBe('33,33');
    expect(basisPointsToInput(5000)).toBe('50');
    expect(basisPointsToInput(1005)).toBe('10,05');
  });
});

describe('unavailableBuckets',()=>{
  const template:DistributionTemplate={id:'t',name:'Stipendio',mode:'percentage',items:[
    {bucketId:'a',bucketName:'Conto',amountCents:null,percentageBasisPoints:5000},
    {bucketId:'gone',bucketName:'Vecchio libretto',amountCents:null,percentageBasisPoints:5000},
  ]};
  it('lists the buckets that are no longer active',()=>{
    expect(unavailableBuckets(template,[{id:'a'}])).toEqual(['Vecchio libretto']);
    expect(unavailableBuckets(template,[{id:'a'},{id:'gone'}])).toEqual([]);
  });
});

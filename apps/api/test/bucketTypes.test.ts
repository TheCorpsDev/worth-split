import { readdirSync,readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe,expect,it } from 'vitest';
import { BUCKET_TYPES } from '../src/services/bucketTypes.js';

describe('bucket types',()=>{
  it('match the values of the bucket_type enum created by the migrations',()=>{
    const dir=join(import.meta.dirname,'../src/db/migrations');
    const sql=readdirSync(dir).filter(file=>file.endsWith('.sql')).sort().map(file=>readFileSync(join(dir,file),'utf8')).join('\n');
    const created=/CREATE TYPE bucket_type AS ENUM \(([^)]*)\)/.exec(sql)?.[1]?.match(/'([^']+)'/g)?.map(value=>value.slice(1,-1))??[];
    const added=[...sql.matchAll(/ALTER TYPE bucket_type ADD VALUE(?: IF NOT EXISTS)? '([^']+)'/g)].map(match=>match[1]!);
    expect([...BUCKET_TYPES].sort()).toEqual([...created,...added].sort());
  });
});

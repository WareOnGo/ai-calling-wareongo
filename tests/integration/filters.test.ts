import {seedLegacyAssignments,seedConnectedCalls} from './fixtures';
import { beforeAll,beforeEach,afterAll,it,expect,vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { query,getPool } from '@/lib/db';
import { getCalls,getCallIds,getCallDetailsByIds,callsExportQuery,countCalls,getFilterOptions } from '@/lib/calls';
import { getRawRecords,getRawRecordIds,getRawRecordsByIds,rawExportQuery,getRawQueueRows,getRawFilterOptions,type RawFilters } from '@/lib/raw';
import { resolveAssignment,assignmentRequestSchema } from '@/lib/assignment-request';
import { listAssignments,matchingAssignmentTotals } from '@/lib/assignments';
import { toCallFilters,toRawFilters,assignmentFiltersSchema } from '@/lib/filters';
import { parseWorkFilters, workHref } from '@/lib/work-filters';
import { personalTotals, personalWork } from '@/lib/personal-work';
// Exercise the database readers on every fixture without Next's cross-request cache.
vi.mock('next/cache', () => ({ unstable_cache: (read: () => unknown) => read }));
const admin={email:'admin@test.example',name:null,isAdmin:true},employee={email:'employee@test.example',name:null,isAdmin:false};
const agent=randomUUID();
let ids:string[];
beforeAll(()=>{if(!process.env.TEST_DATABASE_URL||!['127.0.0.1','localhost','[::1]'].includes(new URL(process.env.TEST_DATABASE_URL).hostname))throw Error('Dedicated local DB only');});
beforeEach(async()=>{
 await query('truncate bolna_ai_attempts, bolna_assignments,bolna_app_users,bolna_call_logs,raw_phones,raw_records,raw_phone_numbers restart identity cascade');
 await query("insert into bolna_app_users(email,role) values ($1,'admin'),($2,'employee')",[admin.email,employee.email]);
 ids=[];
 for(let i=0;i<4;i++){
  const id=randomUUID();ids.push(id);
  await query("insert into raw_records(id,source,source_record_id,city,state,area_sqft,contact_type) values ($1::uuid,$2,$1::text,$3,$4,$5,$6)",[id,i%2?'beta':'alpha',i%2?'Delhi':'Bengaluru',i%2?'Delhi':'Karnataka',i===3?null:(i+1)*1000,i===2?'probable broker':null]);
  const p=(await query('insert into raw_phone_numbers(phone_last10,phone) values ($1,$2) returning phone_id',[`987654321${i}`,`+91987654321${i}`])).rows[0].phone_id;
  await query('insert into raw_phones(master_id,phone_id,is_primary) values ($1,$2,true)',[id,p]);
  await query("insert into bolna_call_logs(id,agent_id,phone_id,to_number,call_type,status,call_created_at,llm_availability,built_up_area_sqft,carpet_area_sqft,expected_rent) values ($1,$2,$3,$4,'outbound','completed',$5,$6,$7,$8,$9)",[id,agent,p,`+91987654321${i}`,`2026-08-0${i+1}T18:30:00Z`,['Available','Unavailable','Unclear','Available'][i],['1,000','2000','3,000 sqft','unknown'][i],['900','1800','','unknown'][i],['45000/month','N/A','unknown','Negotiable'][i]]);
 }
});
afterAll(async()=>{await getPool().end();});
const exported=async(spec:ReturnType<typeof callsExportQuery>)=>(await query<{id:string}>(spec.sql,spec.params)).rows.map(r=>r.id).sort();
it('My Work reads only task context while retaining source fallback, area priority, rent and scope', async () => {
 await query("update raw_records set owner_name='Source owner',metadata=jsonb_build_object('rent','12000','unused',repeat('source metadata ',10000)) where id=$1",[ids[0]]);
 await query("update bolna_call_logs set transcript=repeat('user: Long call evidence. ',10000),notes=repeat('Long AI notes. ',10000) where id=$1",[ids[0]]);
 await seedLegacyAssignments("insert into bolna_assignments(entity_type,entity_id,assignee,assigned_by) values ('call',$1,$2,$3)",[ids[0],employee.email,admin.email]);
 const spy=vi.spyOn(getPool(),'query');
 try {
  const result=await personalWork(employee,'call',{},1);
  expect(result.rows[0]).toMatchObject({who:'Source owner',context:{city:'Bengaluru',area:'900 sqft carpet',rent:'45000/month'}});
  expect(spy).toHaveBeenCalledTimes(2);
  const reads=await Promise.all(spy.mock.results.map(result=>result.value)) as unknown as {rows:unknown[]}[];
  expect(reads.reduce((bytes,result)=>bytes+Buffer.byteLength(JSON.stringify(result.rows)),0)).toBeLessThan(5000);
 } finally { spy.mockRestore(); }
 expect((await personalWork(admin,'call',{},1)).rows).toEqual([]);
 await query("update bolna_assignments set state='dropped' where entity_id=$1",[ids[0]]);
 expect((await personalWork(employee,'call',{},1)).rows).toEqual([]);
});
it('ORs selected values within categories, ANDs across categories; grid/count/export/assignment agree',async()=>{
 const f=toCallFilters({availability:['Available','Unavailable'],source:['alpha','beta'],state:['Delhi'],agent_id:[agent],call_type:['outbound','inbound']});
 const expected=[ids[1],ids[3]].sort(),grid=await getCalls(admin,f);
 expect(grid.rows.map(r=>r.id).sort()).toEqual(expected);expect(grid.total).toBe(2);expect(await countCalls(admin,f)).toBe(2);
 expect((await getCallIds(admin,f,100)).ids.sort()).toEqual(expected);expect(await exported(callsExportQuery(admin,f))).toEqual(expected);
 const resolved=await resolveAssignment(assignmentRequestSchema.parse({entity_type:'call',assignee:employee.email,filters:f}),admin);expect(resolved.options.ids.sort()).toEqual(expected);
});
it('raw repeated Last Result values survive all matching queue, export and assignment resolution',async()=>{
 const f=toRawFilters({last_result:['Available','Unavailable'],source:['alpha','beta'],min_area:'1000',max_area:'2000'});
 const expected=ids.slice(0,2).sort();expect((await getRawRecords(admin,f)).total).toBe(2);
 expect((await getRawRecordIds(admin,f,100)).ids.sort()).toEqual(expected);
 expect(await exported(rawExportQuery(admin,f))).toEqual(expected);
 const queued=await getRawQueueRows(admin,f);expect(queued.rows.map(r=>r.id).sort()).toEqual(expected);
 const resolved=await resolveAssignment(assignmentRequestSchema.parse({entity_type:'record',assignee:employee.email,filters:f}),admin);expect(resolved.options.ids.sort()).toEqual(expected);
});
it('shares negative Raw filters in one read and keeps simple and employee grids on the existing path', async () => {
  const reads = vi.spyOn(getPool(), 'query');
  try {
    for (const filters of [
      { assignment_state: 'unassigned' }, { assignment_state: 'never' }, { assignee: 'none' },
      { assignee: ['none', employee.email] }, { warehouse_match: 'no' },
      { state: ['Karnataka'], warehouse_match: 'no', assignment_state: 'unassigned' },
    ] satisfies RawFilters[]) {
      reads.mockClear();
      await getRawRecords(admin, filters);
      expect(reads, JSON.stringify(filters)).toHaveBeenCalledTimes(1);
    }
    for (const filters of [{}, { state: 'Karnataka' }, { assignee: employee.email }, { assignment_state: 'open' }]) {
      reads.mockClear();
      await getRawRecords(admin, filters);
      expect(reads, JSON.stringify(filters)).toHaveBeenCalledTimes(2);
    }
    for (const assignment_state of ['unassigned', 'never']) {
      reads.mockClear();
      await getRawRecords(admin, { assignment_state });
      const baseline = reads.mock.calls[0];
      for (const assignee of ['none', [employee.email, 'none']]) {
        reads.mockClear();
        await getRawRecords(admin, { assignment_state, assignee });
        expect(reads.mock.calls).toEqual([baseline]);
      }
    }
    reads.mockClear();
    const hidden = await getRawRecords(employee, { assignee: 'none', warehouse_match: 'no' });
    expect(reads).toHaveBeenCalledTimes(2);
    expect(hidden).toMatchObject({ total: 0, rows: [] });
  } finally {
    reads.mockRestore();
  }
});

it('clamps negative-filter pages in numeric area and UUID order, retaining the exact grid projection', async () => {
  await query('update raw_records set area_sqft=900 where id=any($1::uuid[])', [[ids[0], ids[1]]]);
  await query("update bolna_call_logs set transcript=repeat('x',500), notes=repeat('y',500)");
  const expected = await getRawRecords(admin, {});
  expect(expected.rows.map(r => r.id)).toEqual([ids[2], ...ids.slice(0, 2).sort(), ids[3]]);
  const filters = { assignment_state: 'unassigned', warehouse_match: 'no' } as const;
  for (const [requested, pageSize, page] of [
    [-5, 3, 1], [1.9, 3, 1], [2, 3, 2], [999, 2, 2], [Number.MAX_VALUE, 1, 4], [NaN, 2, 1],
  ]) {
    const result = await getRawRecords(admin, { ...filters, page: requested, pageSize });
    expect(result).toStrictEqual({
      total: 4, page, pages: Math.ceil(4 / pageSize), pageSize, terms: [],
      rows: expected.rows.slice((page - 1) * pageSize, page * pageSize),
    });
  }
  expect(await getRawRecords(admin, { ...filters, pageSize: 500 })).toStrictEqual({ ...expected, pageSize: 100 });
  expect(await getRawRecords(admin, { ...filters, state: 'Missing', pageSize: 0, page: 999 }))
    .toStrictEqual({ rows: [], page: 1, pages: 1, pageSize: 1, total: 0, terms: [] });
});

it('keeps retained call ownership, phone aliases, dropped history and mixed caller choices consistent across Raw readers', async () => {
  await query('insert into raw_phones(master_id,phone_id,is_primary) select $1,phone_id,false from raw_phones where master_id=$2', [ids[1], ids[0]]);
  await query('update bolna_call_logs set to_number=null where id=$1', [ids[2]]);
  await seedLegacyAssignments(`insert into bolna_assignments(entity_type,entity_id,assignee,assigned_by,state)
    values ('record',$1,$4,$5,'open'), ('call',$2,$4,$5,'done'), ('record',$3,$4,$5,'dropped')`,
    [ids[0], ids[2], ids[3], employee.email, admin.email]);
  const cases: [RawFilters, string[]][] = [
    [{ assignment_state: 'unassigned' }, [ids[3]]],
    [{ assignment_state: 'never' }, []],
    [{ assignment_state: 'unassigned', assignee: 'none' }, [ids[3]]],
    [{ assignment_state: 'unassigned', assignee: ['none', employee.email] }, [ids[3]]],
    [{ assignment_state: 'unassigned', assignee: employee.email }, []],
    [{ assignment_state: 'never', assignee: ['none', employee.email] }, []],
    [{ assignment_state: 'open', assignee: ['none', employee.email] }, [ids[1], ids[0]]],
    [{ assignee: 'none' }, [ids[3]]],
    [{ assignee: ['none', employee.email] }, [ids[1], ids[0], ids[3]]],
    [{ assignee: ['none', employee.email], assignment_state: 'done' }, [ids[2]]],
    [{ warehouse_match: 'no', state: ['Delhi', 'Karnataka'], assignment_state: 'unassigned', q: '  Delhi  ' }, [ids[3]]],
  ];
  for (const [filters, expected] of cases) {
    const grid = await getRawRecords(admin, filters);
    expect(grid.rows.map(row => row.id), JSON.stringify(filters)).toEqual(expected);
    expect(grid.total).toBe(expected.length);
    expect(grid.terms).toEqual(filters.q ? ['Delhi'] : []);
    expect((await getRawRecordIds(admin, filters, 100)).ids).toEqual(expected);
    const csv = rawExportQuery(admin, filters);
    expect((await query(csv.sql, csv.params)).rows.map(row => row.id)).toEqual(expected);
  }
  const employeeGrid = await getRawRecords(employee, { warehouse_match: 'no', assignee: 'none' });
  expect(employeeGrid.rows.map(row => row.id)).toEqual([ids[0]]);
});

it('uses the execution number before the retained phone, including inbound calls and alternate listing phones', async () => {
  // A retained link to listing 0 must not hide it when the call actually came
  // from listing 1. Listing 2 shares that inbound number as an alternate.
  await query("update bolna_call_logs set call_type='inbound',from_number='+919876543211' where id=$1", [ids[0]]);
  await query('insert into raw_phones(master_id,phone_id,is_primary) select $1,phone_id,false from raw_phones where master_id=$2', [ids[2], ids[1]]);
  await seedLegacyAssignments("insert into bolna_assignments(entity_type,entity_id,assignee,assigned_by,state) values ('call',$1,$2,$3,'done')", [ids[0], employee.email, admin.email]);
  for (const [number, expected] of [
    ['+919876543211', [ids[0], ids[3]]],
    ['+919999999999', [ids[2], ids[1], ids[0], ids[3]]],
    ['123', [ids[2], ids[1], ids[3]]],
  ] as const) {
    await query('update bolna_call_logs set from_number=$1 where id=$2', [number, ids[0]]);
    for (const filters of [
      { assignee: [' none ', 'none'] }, { assignment_state: 'never' },
      { assignment_state: 'unassigned', warehouse_match: 'no', assignee: [employee.email, 'none'] },
    ] satisfies RawFilters[]) {
      const grid = await getRawRecords(admin, filters);
      expect(grid.rows.map(r => r.id)).toEqual(expected);
      expect(grid.total).toBe(expected.length);
      expect((await getRawRecordIds(admin, filters, 100)).ids).toEqual(expected);
      const csv = rawExportQuery(admin, filters);
      expect((await query(csv.sql, csv.params)).rows.map(r => r.id)).toEqual(expected);
      expect((await getRawQueueRows(admin, filters)).rows.map(r => r.id)).toEqual(expected);
    }
  }
});

it('honors direct assignment without a usable phone and never aliases malformed numbers', async () => {
  await query('delete from raw_phones where master_id=$1', [ids[0]]);
  await query("update raw_phone_numbers set phone_last10='short' where phone_last10='9876543211'");
  await query('insert into raw_phones(master_id,phone_id,is_primary) select $1,phone_id,false from raw_phones where master_id=$2', [ids[2], ids[1]]);
  await seedLegacyAssignments(`insert into bolna_assignments(entity_type,entity_id,assignee,assigned_by,state)
    values ('record',$1,$3,$4,'open'),('record',$2,$3,$4,'done')`, [ids[0],ids[1],employee.email,admin.email]);
  for (const filters of [{ assignment_state: 'unassigned' }, { assignment_state: 'never' }, { assignee: 'none' }]) {
    const expected = [ids[2], ids[3]];
    expect((await getRawRecords(admin, filters)).rows.map(r => r.id)).toEqual(expected);
    expect((await getRawRecordIds(admin, filters, 100)).ids).toEqual(expected);
  }
});

it('ranks Raw types globally and keeps the Calls choices limited to linked listings', async () => {
  await query("update raw_records set warehouse_type='shared'");
  await query("update bolna_call_logs set status='balance-low' where id=$1", [ids[0]]);
  await query(`insert into raw_records(source,source_record_id,state,warehouse_type)
    select 'extra',i::text,case when i=1 then '' end,'type-'||lpad(i::text,2,'0') from generate_series(1,30) i
    union all select 'extra','regional-'||i,'Delhi','regional' from generate_series(1,3) i`);
  const raw = await getRawFilterOptions();
  expect(raw).toEqual({
    sources: ['alpha','beta','extra'], states: ['Delhi','Karnataka'], statuses: ['completed'],
    warehouseTypes: ['shared','regional',...Array.from({length:23}, (_,i) => 'type-'+String(i+1).padStart(2,'0'))],
  });
  await query(`insert into raw_phones(master_id,phone_id,is_primary)
    select r.id,rp.phone_id,true from raw_records r cross join raw_phones rp
    where rp.master_id=$1 and r.source='extra' and r.source_record_id in ('1','2')`, [ids[0]]);
  await query("update raw_records set warehouse_type='   ',state='  ' where id=$1", [ids[2]]);
  const calls = await getFilterOptions();
  expect(calls).toMatchObject({
    sources: ['alpha','beta','extra'], states: ['Delhi','Karnataka'], statuses: ['balance-low','completed'],
    warehouseTypes: ['shared','type-01','type-02'],
  });
  expect(calls.agents).toContain(agent);
  await query('delete from raw_phones');
  expect(await getFilterOptions()).toMatchObject({ sources: [], states: [], warehouseTypes: [], statuses: ['balance-low','completed'] });
});

it('city/source/size predicates must match the same listing, while all source cities remain visible',async()=>{
 const extra=randomUUID();await query("insert into raw_records(id,source,source_record_id,city,state,area_sqft) values ($1::uuid,'delta',$1::text,'Mumbai','Maharashtra',9000)",[extra]);
 await query('insert into raw_phones(master_id,phone_id,is_primary) select $1,phone_id,true from raw_phones where master_id=$2',[extra,ids[0]]);
 expect((await getCalls(admin,{city:'mumbai',min_area:9000,max_area:9000})).rows.map(r=>r.id)).toEqual([ids[0]]);
 expect((await getCalls(admin,{city:'Bengaluru',min_area:9000})).total).toBe(0);
 expect((await getCalls(admin,{city:'Mumbai',source:['alpha']})).total).toBe(0);
 expect((await getCalls(admin,{city:'Mumbai'})).rows[0].source_cities).toBe('Bengaluru, Mumbai');
});
it('area bases are explicit, comma numerics accepted and unknown/unparsed values never become zero',async()=>{
 expect((await getCalls(admin,{area_basis:'built_up',min_area:1000,max_area:2000})).rows.map(r=>r.id).sort()).toEqual(ids.slice(0,2).sort());
 expect((await getCalls(admin,{area_basis:'built_up',min_area:0})).total).toBe(2);
 expect((await getCalls(admin,{area_basis:'carpet',max_area:1000})).rows.map(r=>r.id)).toEqual([ids[0]]);
 expect((await getCalls(admin,{min_area:0})).total).toBe(3);
 expect(()=>toCallFilters({min_area:200,max_area:100})).toThrow();expect(()=>toCallFilters({min_area:-1})).toThrow();
});
it('rent excludes placeholders but retains substantive text, including negotiable',async()=>{
 expect((await getCalls(admin,{rent_mentioned:'yes'})).rows.map(r=>r.id).sort()).toEqual([ids[0],ids[3]].sort());
 expect((await getCalls(admin,{rent_mentioned:'no'})).total).toBe(2);
 for(const rent of ['',null,'-','Not mentioned','n/a','Unknown']) expect((await query('select bolna_rent_mentioned($1) as yes',[rent])).rows[0].yes).toBe(false);
});
it('onboarding needs both a staff flag and valid WH ID, and manual result never substitutes AI',async()=>{
 for(let i=0;i<4;i++)await seedLegacyAssignments("insert into bolna_assignments(entity_type,entity_id,assignee,assigned_by,outcome,added_to_db,wh_id) values ('call',$1,$2,$3,$4,$5,$6)",[ids[i],employee.email,admin.email,i===0?'Unavailable':null,i!==1,['1000','1002','N/A',null][i]]);
 expect((await getCalls(admin,{onboarded:'yes',manual_outcome:['Unavailable','none']})).rows.map(r=>r.id)).toEqual([ids[0]]);
 expect((await getCalls(admin,{onboarded:'no'})).total).toBe(3);
 expect((await getCalls(admin,{availability:['Available'],manual_outcome:['Unavailable']})).total).toBe(1);
 expect((await getCalls(employee,{onboarded:'yes'})).total).toBe(1);
});
it('IST date bounds include both midnight edges correctly',async()=>{
 expect((await getCalls(admin,{date_from:'2026-08-02',date_to:'2026-08-02'})).rows.map(r=>r.id)).toEqual([ids[0]]);
 expect(()=>toCallFilters({date_from:'2026-08-03',date_to:'2026-08-02'})).toThrow();
});

it('latest raw call filters use one execution and retain count, queue and export parity',async()=>{
 await query("update bolna_call_logs set recording_url='https://example.test/latest.mp3',transcript='Owner answered' where id=$1",[ids[0]]);
 const f=toRawFilters({last_status:['completed'],date_from:'2026-08-02',date_to:'2026-08-02',has_recording:'yes',has_transcript:'yes'});
 expect((await getRawRecords(admin,f)).rows.map(r=>r.id)).toEqual([ids[0]]);
 expect(await exported(rawExportQuery(admin,f))).toEqual([ids[0]]);
 expect((await getRawRecordIds(admin,f,100)).ids).toEqual([ids[0]]);
 expect((await getRawQueueRows(admin,f)).rows.map(r=>r.id)).toEqual([ids[0]]);
 const later=randomUUID();
 await query("insert into bolna_call_logs(id,phone_id,status,call_created_at) select $1,phone_id,'busy','2026-08-03T01:00:00Z' from bolna_call_logs where id=$2",[later,ids[0]]);
 expect((await getRawRecords(admin,f)).total).toBe(0);
 expect((await getRawRecords(admin,toRawFilters({last_status:'busy',has_recording:'no',date_from:'2026-08-03',date_to:'2026-08-03'}))).rows.map(r=>r.id)).toEqual([ids[0]]);
 expect(()=>toRawFilters({date_from:'2026-08-03',date_to:'2026-08-02'})).toThrow();
});

it('AI attempt presence matches cards rather than treating execution snapshots as recorded dials',async()=>{
 await query(`insert into bolna_ai_attempts(execution_id,provider_call_id,phone_last10,direction,first_observed_at,last_observed_at,raw)
  values($1,'filter-dial','9876543210','outbound',now(),now(),'{}')`,[ids[0]]);
 for(const entity of ['record','call'])await query("insert into bolna_assignments(entity_type,entity_id,assignee,assigned_by) values ($1,$2,$3,$4)",[entity,ids[0],employee.email,admin.email]);
 for(const value of ['yes','no'] as const) {
  const count=value==='yes'?1:3,rf=toRawFilters({has_ai_calls:value}),cf=toCallFilters({has_ai_calls:value});
  expect((await getRawRecords(admin,rf)).total).toBe(count);expect((await getCalls(admin,cf)).total).toBe(count);
  expect(await exported(rawExportQuery(admin,rf))).toHaveLength(count);expect(await exported(callsExportQuery(admin,cf))).toHaveLength(count);
 }
 expect((await listAssignments(admin,{has_ai_calls:'yes'})).total).toBe(2);
 expect((await getCalls(employee,{has_ai_calls:'no'})).total).toBe(0);
 const work=await personalWork(employee,'record',parseWorkFilters({has_ai_calls:'yes'}),1);
 expect(work.total).toBe(1);expect(work.rows[0].aiCount).toBe(1);
});

it('warehouse type must match the same source listing and unmatched calls remain filterable',async()=>{
 await query("update raw_records set warehouse_type='warehouse' where id=$1",[ids[0]]);
 const extra=randomUUID();await query("insert into raw_records(id,source,source_record_id,warehouse_type) values ($1::uuid,'extra',$1::text,'factory')",[extra]);
 await query('insert into raw_phones(master_id,phone_id,is_primary) select $1,phone_id,true from raw_phones where master_id=$2',[extra,ids[0]]);
 const f=toCallFilters({warehouse_type:['factory'],source:'extra',has_listing:'yes'});
 expect((await getCalls(admin,f)).rows.map(r=>r.id)).toEqual([ids[0]]);expect(await exported(callsExportQuery(admin,f))).toEqual([ids[0]]);
 expect((await getCalls(admin,{...f,source:'alpha'})).total).toBe(0);
 await query('delete from raw_phones where master_id=$1',[ids[1]]);
 expect((await getCalls(admin,toCallFilters({has_listing:'no'}))).rows.map(r=>r.id)).toEqual([ids[1]]);
});

it('completion dates and manual call statuses compose without losing caller scope or multi-select values',async()=>{
 for(let i=0;i<3;i++)await seedLegacyAssignments(`insert into bolna_assignments(entity_type,entity_id,assignee,assigned_by,state,completed_at,disposition)
  values ('record',$1,$2,$3,$4,$5,$6)`,[ids[i],i===2?admin.email:employee.email,admin.email,i===1?'open':'done',i===1?null:'2026-08-01T18:30:00Z',i===1?'busy':'connected']);
 const f=assignmentFiltersSchema.parse({completed_from:'2026-08-02',completed_to:'2026-08-02',manual_disposition:['connected','busy']});
 expect((await listAssignments(admin,f)).total).toBe(2);expect((await listAssignments(employee,f)).total).toBe(1);
 const work=parseWorkFilters({completed_from:f.completed_from,completed_to:f.completed_to,manual_disposition:f.manual_disposition,view:'done'});expect(new URL(workHref(work),'http://test').searchParams.getAll('manual_disposition')).toEqual(['connected','busy']);
 expect((await personalTotals(employee.email,work)).record).toEqual({open:0,done:1});
 expect((await personalWork(employee,'record',work,1)).rows.map(r=>r.entityId)).toEqual([ids[0]]);
 expect((await getRawRecords(employee,{manual_disposition:['busy','connected']})).total).toBe(2);
 expect((await getRawRecords(employee,{manual_disposition:'none'})).total).toBe(0);
 expect(()=>assignmentFiltersSchema.parse({completed_from:'2026-08-03',completed_to:'2026-08-02'})).toThrow();
});
it('pagination clamps invalid and excessive pages without dropping criteria; injection stays a bound value',async()=>{
 const f={source:['alpha','beta'],pageSize:1};expect((await getCalls(admin,{...f,page:100})).page).toBe(4);
 expect((await getRawRecords(admin,{...f,page:-5})).page).toBe(1);
 expect((await getCalls(admin,{source:["' OR true --"]})).total).toBe(0);
 expect((await getCalls(employee,{})).total).toBe(0);
 expect(await getCalls(admin,{q:'uniqueNoSuchFixtureTerm',page:999})).toMatchObject({total:0,rows:[],page:1,pages:1});
});
it('assignment history and matching totals accept multiple people, states, outcomes and channels',async()=>{
 for(let i=0;i<3;i++)await seedLegacyAssignments("insert into bolna_assignments(entity_type,entity_id,assignee,assigned_by,state,outcome) values ('record',$1,$2,$3,$4,$5)",[ids[i],i===0?admin.email:employee.email,admin.email,i===2?'done':'open',i===2?'Unavailable':null]);
 const f={assignee:[admin.email,employee.email],state:['open','done'],outcome:['Unavailable','none'],entity_type:['call','record']};
 expect((await listAssignments(admin,f)).total).toBe(3);expect((await matchingAssignmentTotals(admin,f)).reduce((n,r)=>n+Number(r.n),0)).toBe(3);
 expect((await listAssignments(employee,f)).total).toBe(2);
});

it('grid previews stay bounded while search, lazy details and exports preserve complete evidence',async()=>{
 const transcript='user: '+ 'a'.repeat(4000)+' rareSearchTail';
 await query('update bolna_call_logs set transcript=$1 where id=$2',[transcript,ids[0]]);
 const grid=await getCalls(admin,{q:'rareSearchTail'});expect(grid.total).toBe(1);expect(grid.rows[0].transcript).toHaveLength(240);expect(grid.rows[0].raw_matches).toBeNull();
 expect((await getCallDetailsByIds(admin,[ids[0]]))[0].transcript).toBe(transcript);
 const spec=callsExportQuery(admin,{q:'rareSearchTail'});expect((await query(spec.sql,spec.params)).rows[0].transcript).toBe(transcript);
 const raw=(await getRawRecords(admin,{max_area:1000})).rows[0];expect(raw.last_transcript).toHaveLength(240);expect(raw.calls_history).toBeNull();
 const detail=(await getRawRecordsByIds(admin,[ids[0]]))[0];expect(detail.last_transcript).toBe(transcript);expect(detail.calls_history).toHaveLength(1);
});
it('bounded page projections preserve order, distinct rows and employee visibility on every page',async()=>{
 await query("insert into bolna_assignments(entity_type,entity_id,assignee,assigned_by) select 'call',id,$1,$2 from bolna_call_logs where id=any($3::uuid[])",[employee.email,admin.email,ids.slice(1)]);
 const visible=[];for(let page=1;page<=3;page++){const result=await getCalls(employee,{page,pageSize:1});expect(result.total).toBe(3);visible.push(result.rows[0].id);}
 expect(visible).toEqual(ids.slice(1).reverse());
 const all=[];for(let page=1;page<=4;page++)all.push((await getRawRecords(admin,{page,pageSize:1})).rows[0].id);
 expect(new Set(all).size).toBe(4);expect(all).toEqual([ids[2],ids[1],ids[0],ids[3]]);
});

it('assignment reporting filters compose with AI context, notes, warehouse references and IST dates', async () => {
 for (let i=0;i<4;i++) await seedLegacyAssignments(`insert into bolna_assignments(entity_type,entity_id,assignee,assigned_by,state,outcome,added_to_db,wh_id,remarks,assigned_at)
  values ('record',$1,$2,$3,$4,$5,$6,$7,$8,$9)`, [ids[i],employee.email,admin.email,i===0?'done':'open',i===0?'Available':null,i===0,['261,262,263','1261',null,null][i],i===0?'Verified with owner':i===1?'   ':null,`2026-08-0${i+1}T18:30:00Z`]);
 const f={ai_result:['Available','Unavailable'],added_to_db:'yes' as const,wh_id:'262',has_notes:'yes' as const,assigned_by:[admin.email],date_from:'2026-08-02',date_to:'2026-08-02'};
 expect((await listAssignments(admin,f)).rows.map(r=>r.entity_id)).toEqual([ids[0]]);
 expect(await matchingAssignmentTotals(admin,f)).toEqual([{entity_type:'record',state:'done',n:'1'}]);
 expect((await listAssignments(employee,{...f,assignee:admin.email})).total).toBe(0);
 expect((await listAssignments(admin,{wh_id:'261'})).rows.map(r=>r.entity_id)).toEqual([ids[0]]);
 expect((await listAssignments(admin,{has_notes:'no'})).total).toBe(3);
 expect((await listAssignments(admin,{ai_result:['Unavailable'],added_to_db:'no'})).total).toBe(1);
 expect((await listAssignments(admin,{q:"' OR true --"})).total).toBe(0);
});

it('recording, transcript and staff reporting filters match grids, exports and selected IDs', async () => {
 await query("update bolna_call_logs set recording_url='https://example.test/call.mp3',transcript='Owner confirmed' where id=$1",[ids[0]]);
 for (let i=0;i<2;i++) await seedLegacyAssignments("insert into bolna_assignments(entity_type,entity_id,assignee,assigned_by,added_to_db,wh_id,remarks) values ('call',$1,$2,$3,$4,$5,$6)",[ids[i],employee.email,admin.email,i===0,i===0?'261,262':null,i===0?'Notes here':null]);
 const f=toCallFilters({has_recording:'yes',has_transcript:'yes',added_to_db:'yes',wh_id:'262',has_notes:'yes'});
 expect((await getCalls(admin,f)).rows.map(r=>r.id)).toEqual([ids[0]]);
 expect(await exported(callsExportQuery(admin,f))).toEqual([ids[0]]);
 expect((await getCallIds(admin,f,100)).ids).toEqual([ids[0]]);
 expect((await getCalls(employee,f)).total).toBe(1);
 expect((await getCalls(admin,toCallFilters({has_recording:'no',has_transcript:'no'}))).total).toBe(3);
});

it('unassigned call reporting uses legacy DB fields; assigned rows use the visible assignment values', async () => {
 await query("update bolna_call_logs set added_to_db=true,wh_id='9001' where id=any($1::uuid[])",[ids.slice(0,2)]);
 await seedLegacyAssignments("insert into bolna_assignments(entity_type,entity_id,assignee,assigned_by,added_to_db) values ('call',$1,$2,$3,false)",[ids[1],employee.email,admin.email]);
 expect((await getCalls(admin,{added_to_db:'yes',wh_id:'9001'})).rows.map(r=>r.id)).toEqual([ids[0]]);
 expect((await getCalls(admin,{added_to_db:'no',wh_id:'9001'})).total).toBe(0);
});

it('raw AI history uses outcome precedence while latest result remains independently filterable', async () => {
 await query("insert into bolna_call_logs(id,phone_id,to_number,call_type,status,call_created_at,llm_availability) select gen_random_uuid(),phone_id,to_number,'outbound','completed','2026-09-01T00:00:00Z','Unclear' from bolna_call_logs where id=any($1::uuid[])",[ids.slice(0,2)]);
 const f=toRawFilters({ai_result:['Available','Unavailable'],last_result:'Unclear'});
 const expected=ids.slice(0,2).sort();
 expect((await getRawRecords(admin,f)).rows.map(r=>r.id).sort()).toEqual(expected);
 expect(await exported(rawExportQuery(admin,f))).toEqual(expected);
 expect((await getRawRecordIds(admin,f,100)).ids.sort()).toEqual(expected);
 expect((await getRawQueueRows(admin,f)).rows.map(r=>r.id).sort()).toEqual(expected);
 const request=await resolveAssignment(assignmentRequestSchema.parse({entity_type:'record',assignee:employee.email,filters:f}),admin);
 expect(request.options.ids.sort()).toEqual(expected);
 expect((await getRawRecords(admin,{ai_result:'Unavailable'})).rows[0].ai_history_result).toBe('Unavailable');
});

it('presence filters include zero-call and no-phone records without inventing activity', async () => {
 await query('delete from raw_phones where master_id=$1',[ids[3]]);
 expect((await getRawRecords(admin,toRawFilters({has_phone:'0',ai_result:'none'}))).rows.map(r=>r.id)).toEqual([ids[3]]);
 expect((await getRawRecords(admin,toRawFilters({has_phone:'1'}))).total).toBe(3);
 await seedLegacyAssignments("insert into bolna_assignments(entity_type,entity_id,assignee,assigned_by,added_to_db,wh_id,remarks) values ('record',$1,$2,$3,true,'123','Verified')",[ids[0],employee.email,admin.email]);
 await query("insert into bolna_manual_attempts(id,assignment_id,actor,assignee,occurred_at,disposition,request_hash) select gen_random_uuid(),id,assignee,assignee,now(),'no_answer','fixture' from bolna_assignments");
 const f=toRawFilters({added_to_db:'yes',wh_id:'123',has_notes:'yes',has_manual_calls:'yes'});
 expect((await getRawRecords(admin,f)).total).toBe(1);expect(await exported(rawExportQuery(admin,f))).toEqual([ids[0]]);
 expect((await listAssignments(admin,{has_manual_calls:'yes'})).total).toBe(1);
 expect((await getRawRecords(admin,{has_manual_calls:'no'})).total).toBe(3);
});

import type { VerificationFilters } from "./scope";
import { assignedListingPhoneIds } from "./assignment-contacts";
import { warehouseIdsSql } from './warehouse-contacts';
import { aiAttemptsExistSql, aiAttemptSummarySql, type AiAttemptSummary } from "./ai-summary";
import {rawSearch,matchesSearch} from "./search";
import {cityWhere,dateRangeWhere,hasText} from "./filter-values";
import type {PoolClient} from 'pg';
import { categoryWhere,filterValues,type FilterValue } from "./filter-values";
import { ApiError } from "./api";
import { unstable_cache } from "next/cache";
import { query } from "@/lib/db";
import { deriveCat, normNum, type QueueSel } from "@/lib/queue";
import { assignmentScope, currentAssignmentLateral, contactTargets, ownershipFilter,verificationFilters, type Viewer } from "@/lib/scope";

// Read layer for the raw master warehouse dataset (raw_records). Mirrors lib/calls.ts.
// Powers the raw listing view and server-validated batch selection.

export type RawRow = {
  warehouse_ids: number[];
  ai_summary: AiAttemptSummary;
  ai_attempt_count:number;ai_inbound_count:number;ai_conversation_count:number;
  ai_history_result: 'Available' | 'Unavailable' | 'Unclear' | null;
  id: string;
  source: string | null;
  source_record_id: string | null;
  owner_name: string | null;
  owner_first_name: string | null;
  phone: string | null;          // primary phone (+91…)
  phone_count: number;           // how many numbers on this listing
  warehouse_type: string | null;
  listing_status: string | null;
  area_sqft: string | null;
  rent: string | null;           // from metadata
  address: string | null;
  city: string | null;
  state: string | null;
  contact_type: string | null;   // 'probable broker' | null
  email: string | null;          // from metadata
  // call history on this record's number(s) (via bolna_call_logs)
  call_count: number;
  last_called_at: string | null;
  last_status: string | null;
  last_availability: string | null;
  last_transcript: string | null;
  last_recording_url: string | null;
  last_notes: string | null;
  calls_history: { at: string | null; status: string | null; availability: string | null }[] | null;
  // current assignment — the human-calling channel, parallel to the AI calls above
  assigned_to: string | null;
  assignment_assignee: string | null;
  // bigint → pg hands these back as strings, not numbers (same reason area_sqft and
  // the count(*) columns are read as text). Only ever used as a URL segment.
  assignment_id: string | null;
  assignment_state: string | null;
  assignment_closure_reason: string | null;
  assignment_outcome: string | null;
  assignment_remarks: string | null;
  assignment_note: string | null;
  assignment_added_to_db: boolean | null;
  assignment_wh_id: string | null;
  manual_attempt_count:number|null;
  manual_disposition:string|null;
  manual_next_due_at:string|null;
  manual_last_attempt_at:string|null;
};

export type RawFilters = VerificationFilters & {
  q?: string;
  source?: FilterValue;
  state?: FilterValue;
  city?: string;
  warehouse_type?: FilterValue;
  contact?: FilterValue;              // "broker" | "owner"
  called?: string;              // "yes" | "no" — already called or not
  ai_result?: FilterValue;
  has_ai_calls?: "yes" | "no"; last_status?: FilterValue;
  date_from?: string; date_to?: string; has_recording?: "yes" | "no"; has_transcript?: "yes" | "no";
  last_result?: FilterValue;        // most-recent call availability: Available | Unavailable | Unclear
  min_area?: number;
  max_area?: number;
  has_phone?: boolean;
  manual_outcome?:FilterValue;onboarded?:"yes"|"no";
  assignment_state?: string;
  assignee?: FilterValue;             // admin-only: filter by owner ("none" = unassigned)
  page?: number;
  pageSize?: number;
};



export const RAW_PAGE_SIZE = 50;

const SELECT_LIST = `
  ${warehouseIdsSql("'record'", 'r.id')} as warehouse_ids,
  r.id, r.source, r.source_record_id, r.owner_name, r.owner_first_name,
  r.warehouse_type, r.listing_status, r.area_sqft::text as area_sqft,
  r.metadata->>'rent'  as rent,
  r.metadata->>'email' as email,
  r.address, r.city, r.state, r.contact_type,
  (select pp.phone from raw_phones rp join raw_phone_numbers pp on pp.phone_id = rp.phone_id
     where rp.master_id = r.id and nullif(trim(pp.phone), '') is not null order by rp.is_primary desc, rp.phone_id limit 1) as phone,
  (select count(*) from raw_phones rp where rp.master_id = r.id)     as phone_count,
  coalesce(calls.call_count, 0)        as call_count,
  calls.last_called_at::text           as last_called_at,
  calls.last_status                    as last_status,
  calls.last_availability              as last_availability,
  ai.result                           as ai_history_result,
  calls.last_transcript                as last_transcript,
  calls.last_recording_url             as last_recording_url,
  calls.last_notes                     as last_notes,
  calls.calls_history                  as calls_history,
  asg.current_assignee                 as assigned_to,
  asg.assignee                         as assignment_assignee,
  asg.assignment_id                    as assignment_id,
  asg.state                            as assignment_state,
  asg.outcome                          as assignment_outcome,
  asg.remarks                          as assignment_remarks,
  asg.note                             as assignment_note,
  asg.asg_added                        as assignment_added_to_db,
  asg.asg_wh                           as assignment_wh_id,
  ai.outbound as ai_attempt_count, ai.inbound as ai_inbound_count, ai.conversations as ai_conversation_count,
  row_to_json(ai) as ai_summary,
  asg.closure_reason as assignment_closure_reason,asg.manual_attempt_count,asg.disposition as manual_disposition,asg.next_due_at::text as manual_next_due_at,asg.last_attempt_at::text as manual_last_attempt_at`;

// Call history aggregated across all of a record's phone numbers.
const CALLS_JOIN = `
  left join lateral (
    select totals.call_count, recent.last_called_at, recent.last_status, recent.last_availability,
           recent.last_transcript, recent.last_recording_url, recent.last_notes, history.calls_history
    from (
      select count(*) as call_count
      from raw_phones rp join bolna_call_logs cl on cl.phone_id = rp.phone_id
      where rp.master_id = r.id and cl.status is distinct from 'balance-low'
    ) totals
    left join lateral (
      select cl.call_created_at as last_called_at, cl.status as last_status,
             bolna_availability(cl.status, cl.llm_availability) as last_availability,
             cl.transcript as last_transcript, cl.recording_url as last_recording_url, cl.notes as last_notes
      from raw_phones rp join bolna_call_logs cl on cl.phone_id = rp.phone_id
      where rp.master_id = r.id and cl.status is distinct from 'balance-low' order by cl.call_created_at desc nulls last, cl.id desc limit 1
    ) recent on true
    left join lateral (
      select jsonb_agg(jsonb_build_object('at', at, 'status', status, 'availability', availability) order by at desc nulls last, id desc) as calls_history
      from (select cl.id, cl.call_created_at as at, cl.status, bolna_availability(cl.status, cl.llm_availability) as availability
        from raw_phones rp join bolna_call_logs cl on cl.phone_id = rp.phone_id
        where rp.master_id = r.id and cl.status is distinct from 'balance-low' order by cl.call_created_at desc nulls last, cl.id desc limit 20) recent_calls
    ) history on true
  ) calls on true
  left join lateral (${aiAttemptSummarySql("record", "r.id")}) ai on true`;

// Grid rows keep a short preview. Full evidence is fetched by Details or CSV.
const GRID_SELECT = SELECT_LIST
  .replace('calls.last_transcript                as last_transcript', 'left(calls.last_transcript, 240)     as last_transcript')
  .replace('calls.last_notes                     as last_notes', 'left(calls.last_notes, 240)          as last_notes')
  .replace('calls.calls_history                  as calls_history', 'null::jsonb                         as calls_history');
const GRID_CALLS_JOIN = CALLS_JOIN.replace('history.calls_history', 'null::jsonb as calls_history')
  .replace(/    left join lateral \(\n      select jsonb_agg[\s\S]*?\) history on true/, '');

// The current assignment (human-calling channel). Same shape and precedence as the
// one baked into bolna_call_analysis, so both grids answer "who owns this" alike.


// `viewer` is FIRST and required: the employee scope applied here is what keeps an
// employee from reading the whole scraped corpus, and putting it in the shared
// builder means the CSV export and queue endpoint inherit it automatically.
function buildFilter(viewer: Viewer, f: RawFilters, extra: string[] = []): { whereSql: string; params: unknown[]; terms: string[] } {
  const where = [...extra];
  const params: unknown[] = [];

  const scope = assignmentScope(viewer, "record", "r.id", params);
  if (scope) where.push(scope);

  const terms = (f.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 6);
  for (const term of terms) {
    params.push(term);
    const pp = `$${params.length}`;
    where.push(`r.id in (select rs.id from raw_records rs where ${matchesSearch(rawSearch('rs'),pp)}
      union select rp.master_id from raw_phone_numbers p join raw_phones rp using(phone_id) where p.phone ilike '%'||${pp}||'%')`);
  }

  for(const [column,value] of [["r.source",f.source],["r.state",f.state],["r.warehouse_type",f.warehouse_type]] as const){const clause=categoryWhere(column,value,params);if(clause)where.push(clause);}
  if(f.city)where.push(cityWhere("r.city",f.city,params));
  const contacts=filterValues(f.contact),contactChoices:string[]=[];
  if(contacts.includes('broker'))contactChoices.push("r.contact_type='probable broker'");
  if(contacts.includes('owner'))contactChoices.push("r.contact_type is null");
  if(contactChoices.length)where.push(`(${contactChoices.join(' or ')})`);
  where.push(...verificationFilters('record','r.id',viewer,f,params));
  if (f.min_area != null) { params.push(f.min_area); where.push(`r.area_sqft >= $${params.length}`); }
  if (f.max_area != null) { params.push(f.max_area); where.push(`r.area_sqft <= $${params.length}`); }
  if (f.has_phone !== undefined) { where.push(`${f.has_phone ? "" : "not "}exists (select 1 from raw_phones rp join raw_phone_numbers p using (phone_id) where rp.master_id = r.id and nullif(trim(p.phone), '') is not null)`); }
  // already-called filter: does any of the record's numbers have a call_log?
  const calledExists = `exists (select 1 from raw_phones rp join bolna_call_logs cl on cl.phone_id = rp.phone_id where rp.master_id = r.id and cl.status is distinct from 'balance-low')`;
  if (f.called === "yes") { where.push(calledExists); }
  if (f.called === "no") { where.push(`not ${calledExists}`); }
  // most-recent call's result (self-contained subquery → works in count + rows)
  if (filterValues(f.last_result).length) {
    const clause=categoryWhere(`(select bolna_availability(cl.status, cl.llm_availability) from raw_phones rp join bolna_call_logs cl
                 on cl.phone_id = rp.phone_id where rp.master_id = r.id and cl.status is distinct from 'balance-low'
                 order by cl.call_created_at desc nulls last, cl.id desc limit 1)`,f.last_result,params,"none");
    if(clause)where.push(clause);
  }
  if (filterValues(f.ai_result).length) {
    const clause = categoryWhere(`(select case max(case bolna_availability(cl.status,cl.llm_availability)
      when 'Available' then 3 when 'Unavailable' then 2 when 'Unclear' then 1 end)
      when 3 then 'Available' when 2 then 'Unavailable' when 1 then 'Unclear' end
      from raw_phones rp join bolna_call_logs cl using(phone_id)
      where rp.master_id=r.id and cl.status is distinct from 'balance-low')`, f.ai_result, params, 'none');
    if (clause) where.push(clause);
  }
  if (f.has_ai_calls) where.push(`${f.has_ai_calls === 'no' ? 'not ' : ''}${aiAttemptsExistSql('record','r.id')}`);
  const latest = (column: string) => `(select cl.${column} from raw_phones rp join bolna_call_logs cl using(phone_id)
    where rp.master_id=r.id and cl.status is distinct from 'balance-low' order by cl.call_created_at desc nulls last, cl.id desc limit 1)`;
  const lastStatus = categoryWhere(latest('status'), f.last_status, params, 'none');
  if (lastStatus) where.push(lastStatus);
  where.push(...dateRangeWhere(latest('call_created_at'), f.date_from, f.date_to, params));
  for (const [column,value] of [['recording_url',f.has_recording],['transcript',f.has_transcript]] as const) {
    if (value) where.push(`${value === 'no' ? 'not ' : ''}(${hasText(latest(column))})`);
  }
  if (viewer.isAdmin) where.push(...ownershipFilter("record", "r.id", f, params));

  const whereSql = where.length ? `where ${where.join(" and ")}` : "";
  return { whereSql, params, terms };
}

const GRID_ORDER = "r.area_sqft desc nulls last, r.id";

// Both plans enrich only the selected page. The assignment join may append
// employee scope parameters, so build it after the count on the simple path.
function gridFrom(viewer: Viewer, params: unknown[]) {
  return `from page_rows r ${GRID_CALLS_JOIN} ${currentAssignmentLateral("record", "r.id", viewer, params)}
       order by ${GRID_ORDER}`;
}

function buildGridFilter(viewer: Viewer, filters: RawFilters) {
  const f = { ...filters };
  const phones: string[] = [];
  const where: string[] = [];
  const callers = viewer.isAdmin ? filterValues(f.assignee) : [];
  const includesNone = callers.includes("none");

  if (viewer.isAdmin) {
    // A mixed caller list is a union. Only replace "none" when it's the sole
    // choice or an explicit negative state already requires it.
    const state = f.assignment_state || (includesNone && callers.length === 1 ? "unassigned" : undefined);
    if (state === "unassigned" || state === "never") {
      const assigned = assignedListingPhoneIds(state);
      phones.push(assigned.phones);
      where.push(assigned.direct);
      delete f.assignment_state;
      if (includesNone) delete f.assignee;
    }
    if (f.warehouse_match === "no") {
      phones.push(`select p.phone_id from bolna_warehouse_contacts w
        join raw_phone_numbers p using(phone_last10)`);
      delete f.warehouse_match;
    }
  }
  if (phones.length) {
    where.push(`not exists (select 1 from raw_phones rp join excluded_phones using(phone_id)
      where rp.master_id=r.id)`);
  }
  return {
    ...buildFilter(viewer, f, where),
    exclusions: phones.length ? `excluded_phones as materialized (${phones.join(" union all ")}),` : "",
    reuseMatches: phones.length > 0 || includesNone,
  };
}

export async function getRawRecords(viewer: Viewer, f: RawFilters) {
  const { whereSql, params, terms, exclusions, reuseMatches } = buildGridFilter(viewer, f);
  const requestedPage = Number.isFinite(f.page) ? Math.max(1, Math.floor(f.page!)) : 1;
  const pageSize = Number.isFinite(f.pageSize) ? Math.max(1, Math.min(100, Math.floor(f.pageSize!))) : RAW_PAGE_SIZE;
  const pagination = (total: number) => {
    const pages = Math.max(1, Math.ceil(total / pageSize));
    return { total, page: Math.min(requestedPage, pages), pageSize, pages, terms };
  };

  // Negative ownership and warehouse checks expand phone aliases. Share that
  // work across count and page, but keep simple pages on bolna_raw_page_order.
  if (reuseMatches) {
    const size = `$${params.push(pageSize)}::bigint`;
    const pageIndex = `$${params.push(Math.min(requestedPage - 1, Number.MAX_SAFE_INTEGER))}::bigint`;
    const result = await query<RawRow & { match_count: string }>(
      `with ${exclusions} matches as materialized (
         select r.id, r.area_sqft from raw_records r ${whereSql}
       ), totals as (
         select count(*) as n from matches
       ), page_rows as materialized (
         select r.* from raw_records r join (
           select r.id from matches r order by ${GRID_ORDER}
           limit ${size}
           offset (select least(${pageIndex}, greatest(n - 1, 0) / ${size}) * ${size} from totals)
         ) page_ids on page_ids.id = r.id
       )
       select (select n::text from totals) as match_count, ${GRID_SELECT}
       ${gridFrom(viewer, params)}`,
      params,
    );
    // The offset is clamped to the last page in the same snapshot. Only an
    // empty match set can return no rows.
    const total = Number(result.rows[0]?.match_count ?? 0);
    const rows = result.rows.map(({ match_count, ...row }) => row);
    return { rows, ...pagination(total) };
  }

  const countRes = await query<{ n: string }>(
    `select count(*)::text n from raw_records r ${whereSql}`,
    params,
  );
  const info = pagination(Number(countRes.rows[0].n));
  const offset = (info.page - 1) * pageSize;
  const rowsRes = await query<RawRow>(
    `with page_rows as materialized (select r.* from raw_records r ${whereSql}
       order by ${GRID_ORDER} limit ${pageSize} offset ${offset})
     select ${GRID_SELECT}
       ${gridFrom(viewer, params)}`,
    params,
  );
  return { rows: rowsRes.rows, ...info };
}

// Export rows carry the full source metadata JSON on top of the grid columns. Kept
// out of the grid's SELECT_LIST so per-page fetches don't haul the jsonb blob.
export type RawExportRow = RawRow & { metadata: Record<string, unknown> | null };

// Small scoped detail/personal-work reads; CSV uses rawExportQuery.
export async function getRawRecordsByIds(viewer: Viewer, ids: string[]): Promise<RawExportRow[]> {
  if (ids.length === 0) return [];
  const { whereSql, params } = buildFilter(viewer, {});
  if (ids.length > 1000) throw new ApiError(400, "Too many detail IDs; use the export endpoint");
  params.push(ids);
  const idClause = `r.id = any($${params.length})`;
  const where = whereSql ? `${whereSql} and ${idClause}` : `where ${idClause}`;
  const res = await query<RawExportRow>(
    `select ${SELECT_LIST}, r.metadata as metadata
       from raw_records r ${CALLS_JOIN} ${currentAssignmentLateral("record", "r.id", viewer, params)} ${where}
       order by r.area_sqft desc nulls last, r.id`,
    params,
  );
  return res.rows;
}

// Just the ids matching the filters — the "assign everything that matches" path.
export async function getRawRecordIds(
  viewer: Viewer,
  f: RawFilters,
  cap: number,
  opts: { requirePhone?: boolean } = {},
): Promise<{ ids: string[]; capped: boolean; excludedNoPhone: number }> {
  const { whereSql, params } = buildFilter(viewer, f);

  // Assignment means "someone should ring this", so a record with no number is not
  // assignable — the grid already renders its checkbox disabled for exactly that
  // reason, and the dispatch path drops it as skippedNoNumber. Without this, an
  // "assign all matching" would hand out rows the employee cannot action. The count
  // is returned rather than hidden, same as every other drop in the dispatch flow.
  const phoneExists = `exists (select 1 from raw_phones rp join raw_phone_numbers p using (phone_id) where rp.master_id = r.id and nullif(trim(p.phone), '') is not null)`;
  const where = (extra: string) =>
    whereSql ? (extra ? `${whereSql} and ${extra}` : whereSql) : (extra ? `where ${extra}` : "");

  const res = await query<{ id: string }>(
    `select r.id from raw_records r ${where(opts.requirePhone ? phoneExists : "")}
       order by r.area_sqft desc nulls last, r.id limit ${cap + 1}`,
    params,
  );

  let excludedNoPhone = 0;
  if (opts.requirePhone) {
    const n = await query<{ n: string }>(
      `select count(*)::text n from raw_records r ${where(`not ${phoneExists}`)}`,
      params,
    );
    excludedNoPhone = Number(n.rows[0].n);
  }

  const ids = res.rows.map((r) => r.id);
  return ids.length > cap
    ? { ids: ids.slice(0, cap), capped: true, excludedNoPhone }
    : { ids, capped: false, excludedNoPhone };
}

// Minimal row for the "queue for calling" batch — one per matching record that has
// a phone, across ALL pages (not just the current one). Feeds the CSV preview; the
// client dedups by number in preprocessing before dispatch. `cat` flags records whose
// number was already called, by last outcome (''=fresh) so the UI can warn/purge them.
export type { CallCat, QueueSel as QueueRow } from "@/lib/queue";

const QUEUE_CAP = 20000; // safety ceiling; Delhi (largest city set) is ~2.5k

// Raw shape from SQL before classification; `cat` is derived in JS via the shared,
// unit-tested deriveCat() so server and client tag identically.
type QueueRowSql = {
  warehouse_ids: number[];
  id: string; name: string; contact: string | null; area: string; state: string;
  call_count: string; last_avail: string | null; last_status: string | null; phones:string[]; owners:NonNullable<QueueSel["owners"]>;
};

// Shared projection: primary phone, name/area/state, and last-call info for cat.
// `where` and `params` are spliced in by the callers (filters vs. explicit ids).
const QUEUE_SELECT = `
  select r.id,
         ${warehouseIdsSql("'record'", 'r.id')} as warehouse_ids,
         coalesce(r.owner_first_name, r.owner_name, '') as name,
         (select pp.phone from raw_phones rp join raw_phone_numbers pp on pp.phone_id = rp.phone_id
            where rp.master_id = r.id and nullif(trim(pp.phone), '') is not null order by rp.is_primary desc, rp.phone_id limit 1) as contact,
         coalesce(r.city, '')  as area,
         coalesce(r.state, '') as state,
         array(select p.phone_last10 from raw_phones rp join raw_phone_numbers p using(phone_id) where rp.master_id=r.id order by p.phone_last10) as phones,
         coalesce((select jsonb_agg(jsonb_build_object('email',x.assignee,'name',x.name,'state',x.state,'outcome',x.outcome)) from (
          select a.assignee,max(u.name) name,a.state,string_agg(distinct a.outcome,', ') outcome
          from bolna_assignments a join bolna_app_users u on u.email=a.assignee
          where a.state in ('open','done') and (a.entity_type,a.entity_id) in (${contactTargets("'record'",'r.id')})
          group by a.assignee,a.state order by a.assignee,a.state) x),'[]') as owners,
         coalesce(c.n, 0)::text as call_count,
         c.last_avail           as last_avail,
         c.last_status          as last_status
    from raw_records r
    left join lateral (
      select count(*) n,
             (array_agg(bolna_availability(cl.status, cl.llm_availability) order by cl.call_created_at desc nulls last, cl.id))[1] as last_avail,
             (array_agg(cl.status order by cl.call_created_at desc nulls last, cl.id))[1] as last_status
      from raw_phones rp join bolna_call_logs cl on cl.phone_id = rp.phone_id
      where rp.master_id = r.id and cl.status is distinct from 'balance-low'
    ) c on true`;

function toQueueSel(r: QueueRowSql, queued: Set<string>): QueueSel {
  const contact = r.contact ?? "";
  return {
    id: r.id, name: r.name, contact, area: r.area, state: r.state,
    cat: deriveCat(r.call_count, r.last_avail, r.last_status),
    phones:r.phones,warehouseIds:r.warehouse_ids,owners:r.owners,aiCalls:Number(r.call_count),
    queued: r.phones.some(phone=>queued.has(phone)),
  };
}

// Include both active/uncertain batches and durable phone reservations.
export async function getQueuedNumberSet(client?:Pick<PoolClient,"query">): Promise<Set<string>> {
  const res = await (client??{query}).query<{ contact_number: string }>(
    `select distinct i.contact_number
       from call_batch_items i join call_batches b on b.id = i.batch_id
      where b.state in ('sending', 'creating', 'scheduling', 'scheduled', 'uncertain')
      union select phone_last10 as contact_number from bolna_dispatch_reservations`,
  );
  return new Set(res.rows.map((r) => normNum(r.contact_number)));
}

export async function getRawQueueRows(viewer: Viewer, f: RawFilters): Promise<{ rows: QueueSel[]; capped: boolean; total: number; skippedNoPhone: number }> {
  const { whereSql, params } = buildFilter(viewer, f);
  // Must have a phone to call. Already-called records are NOT excluded here — they
  // are flagged via `cat` so the client can warn and let the user purge them.
  const phoneExists = `exists (select 1 from raw_phones rp join raw_phone_numbers p using (phone_id) where rp.master_id = r.id and nullif(trim(p.phone), '') is not null)`;
  const where = whereSql ? `${whereSql} and ${phoneExists}` : `where ${phoneExists}`;

  const [res, queued, counts] = await Promise.all([
    query<QueueRowSql>(
      `${QUEUE_SELECT} ${where}
         order by r.area_sqft desc nulls last, r.id
         limit ${QUEUE_CAP + 1}`,
      params,
    ),
    getQueuedNumberSet(),
    query<{ total: string; missing: string }>(`select count(*)::text total, count(*) filter (where not ${phoneExists})::text missing from raw_records r ${whereSql}`, params),
  ]);
  const rows = res.rows.map((r) => toQueueSel(r, queued));
  const capped = rows.length > QUEUE_CAP;
  return { rows: capped ? rows.slice(0, QUEUE_CAP) : rows, capped, total: Number(counts.rows[0].total), skippedNoPhone: Number(counts.rows[0].missing) };
}

// Re-fetch specific records by id — the dispatch path uses this so the numbers sent
// to Bolna come from the DB, never from client-supplied data.
export async function getRawQueueRowsByIds(viewer: Viewer, ids: string[], client?:Pick<PoolClient,"query">): Promise<QueueSel[]> {
  if (ids.length === 0) return [];
  const { whereSql, params } = buildFilter(viewer, {});
  params.push(ids.slice(0, QUEUE_CAP));
  const idClause = `r.id = any($${params.length})`;
  const where = whereSql ? `${whereSql} and ${idClause}` : `where ${idClause}`;
  const [res, queued] = await Promise.all([
    (client??{query}).query<QueueRowSql>(`${QUEUE_SELECT} ${where} order by r.area_sqft desc nulls last, r.id`, params),
    getQueuedNumberSet(client),
  ]);
  return res.rows.map((r) => toQueueSel(r, queued));
}

export const getRawFilterOptions = unstable_cache(_getRawFilterOptions, ["raw-filter-options-v2"], { revalidate: 600 });

async function _getRawFilterOptions() {
  // Count state/type pairs once. Recombine counts across states before taking
  // the global top 25, and keep the separate index-only source lookup.
  return (await query<{sources:string[];states:string[];warehouseTypes:string[];statuses:string[]}>(`
    with properties as (
      select state,warehouse_type,count(*) as listings from raw_records
      group by state,warehouse_type
    )
    select
    array(select distinct source from raw_records where source is not null order by source) as sources,
    array(select distinct state from properties where state is not null and state <> '' order by state) as states,
    array(select warehouse_type from properties where warehouse_type is not null
      group by warehouse_type order by sum(listings) desc,warehouse_type limit 25) as "warehouseTypes",
    array(select distinct status from bolna_call_logs where status is not null and status <> 'balance-low' order by status) as statuses`)).rows[0];
}

export function rawExportQuery(viewer: Viewer, f: RawFilters, ids?: string[]): import("./export").ExportQuery {
  const built = buildFilter(viewer, ids ? {} : f);
  const params = built.params;
  let where = built.whereSql;
  if (ids) { params.push(ids); where += `${where ? " and" : "where"} r.id = any($${params.length}::uuid[])`; }
  const countParams = [...params];
  const join = currentAssignmentLateral("record", "r.id", viewer, params);
  return { sql: `select ${SELECT_LIST}, r.metadata from raw_records r ${CALLS_JOIN} ${join} ${where} order by r.area_sqft desc nulls last, r.id`,
    countSql: `select count(*)::text n from raw_records r ${where}`, params, countParams };
}

/** Source-property context for one authorized task; never includes other callers' notes. */
export async function getRelatedListings(viewer: Viewer, entity: "record" | "call", id: string) {
  const params: unknown[] = [id];
  const scope = assignmentScope(viewer, entity, "seed.id", params);
  const table = entity === "record" ? "raw_records" : "bolna_call_logs";
  return (await query<{ id: string; owner_name: string | null; city: string | null; state: string | null; area_sqft: string | null; address: string | null; source: string }>(
    `select distinct r.id,r.owner_name,r.city,r.state,r.area_sqft::text,r.address,r.source
       from ${table} seed
       join bolna_assignment_contacts target on target.entity_type='${entity}' and target.entity_id=seed.id
       join raw_phone_numbers p on p.phone_last10=target.phone_last10
       join raw_phones rp on rp.phone_id=p.phone_id join raw_records r on r.id=rp.master_id
      where seed.id=$1::uuid${scope ? ` and ${scope}` : ""}
      order by r.id limit 101`, params)).rows;
}

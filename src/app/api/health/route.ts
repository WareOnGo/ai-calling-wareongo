import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { wagReady } from "@/lib/wag-access";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  const wag = wagReady();
  try {
    const events = (await query(`select
      count(*) filter (where status in ('pending','failed') and attempts < max_attempts)::int as pending,
      count(*) filter (where status = 'processing')::int as processing,
      count(*) filter (where status = 'processing' and lease_until <= now())::int as expired_leases,
      count(*) filter (where status <> 'processed' and attempts >= max_attempts)::int as exhausted
      from bolna_webhook_events`)).rows[0];
    const jobs = (await query(`select count(*) filter (where completed_at is null and attempts >= 8)::int as exhausted,
      count(*) filter (where completed_at is null and lease_until <= now())::int as expired_leases from bolna_call_jobs`)).rows[0];
    const ok = await wag;
    return NextResponse.json({ ok, db: "up", wag: ok ? "up" : "unavailable", pending: events.pending, events, jobs },
      { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[health] database check failed", error);
    return NextResponse.json({ ok: false, db: "down", wag: await wag ? "up" : "unavailable" }, { status: 503 });
  }
}

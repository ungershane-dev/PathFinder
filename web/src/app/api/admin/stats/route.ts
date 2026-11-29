import { NextResponse } from "next/server";
import { adminDb, currentUser, isAdmin } from "@/lib/server/db";

interface DailyRow {
  day: string;
  visitors: number;
  page_views: number;
  plan_requests: number;
  schedules_built: number;
  path_clicks: number;
  transcripts_added: number;
  sign_ins: number;
  active_planners: number;
}

export async function GET(req: Request) {
  const who = await currentUser(req);
  if (!who || !isAdmin(who.user.email)) return NextResponse.json({ error: "Admins only." }, { status: 403 });
  const db = adminDb()!;

  const [daily, students, saved, ai] = await Promise.all([
    db.from("daily_stats").select("*").limit(60),
    db.from("profiles").select("id", { count: "exact", head: true }),
    db.from("saved_schedules").select("id", { count: "exact", head: true }),
    db
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("name", "plan_request")
      .eq("props->>used_ai", "true")
      .gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString()),
  ]);

  const rows = (daily.data ?? []) as DailyRow[];
  const sum = (key: keyof DailyRow, days: number) =>
    rows.slice(0, days).reduce((n, r) => n + Number(r[key] ?? 0), 0);

  // Distinct visitors over 7 and 30 days need a real distinct count, not a sum of days
  const distinct = async (days: number) => {
    const { data } = await db
      .from("events")
      .select("anon_id")
      .eq("name", "page_view")
      .gte("created_at", new Date(Date.now() - days * 86400000).toISOString())
      .limit(50000);
    return new Set((data ?? []).map((r) => r.anon_id)).size;
  };
  const [visitors7, visitors30] = await Promise.all([distinct(7), distinct(30)]);

  return NextResponse.json({
    totals: {
      signed_up_students: students.count ?? 0,
      saved_schedules: saved.count ?? 0,
      visitors_7d: visitors7,
      visitors_30d: visitors30,
      plan_requests_7d: sum("plan_requests", 7),
      schedules_built_7d: sum("schedules_built", 7),
      path_clicks_7d: sum("path_clicks", 7),
      ai_requests_30d: ai.count ?? 0,
    },
    daily: rows,
  });
}

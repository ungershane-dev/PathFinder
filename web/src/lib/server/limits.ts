import "server-only";
import { adminDb } from "./db";

// Daily limits on AI requests, so a bug or a bored student can't run up the bill.
// Over the limit, PathFinder still works: it falls back to the built-in parser.

export const AI_DAILY_LIMIT_ANON = Number(process.env.AI_DAILY_LIMIT_ANON ?? 30);
export const AI_DAILY_LIMIT_USER = Number(process.env.AI_DAILY_LIMIT_USER ?? 80);
export const AI_DAILY_LIMIT_TOTAL = Number(process.env.AI_DAILY_LIMIT_TOTAL ?? 5000);

// Best-effort memory counter (per server instance), used when there's no database.
const memory = new Map<string, { day: string; n: number }>();
const today = () => new Date().toISOString().slice(0, 10);

function bump(key: string): number {
  const d = today();
  const cur = memory.get(key);
  const n = cur && cur.day === d ? cur.n + 1 : 1;
  memory.set(key, { day: d, n });
  if (memory.size > 20000) memory.clear();
  return n;
}

/** Returns true if this request may use the AI. Call once per request. */
export async function allowAi(anonId: string, userId: string | null, ip: string | null): Promise<boolean> {
  const limit = userId ? AI_DAILY_LIMIT_USER : AI_DAILY_LIMIT_ANON;
  const who = userId ?? `${anonId}|${ip ?? ""}`;
  if (bump(`who:${who}`) > limit) return false;
  if (ip && !userId && bump(`ip:${ip}`) > limit * 3) return false;
  if (bump("total") > AI_DAILY_LIMIT_TOTAL) return false;

  const db = adminDb();
  if (!db) return true;
  try {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const q = db
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("name", "plan_request")
      .eq("props->>used_ai", "true")
      .gte("created_at", since);
    const { count } = userId ? await q.eq("user_id", userId) : await q.eq("anon_id", anonId);
    return (count ?? 0) < limit;
  } catch {
    return true;
  }
}

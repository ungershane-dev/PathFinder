import "server-only";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

// Everything here is optional: with no Supabase settings, PathFinder runs
// anonymously and these helpers quietly do nothing.

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;

export const dbEnabled = Boolean(URL && ANON && SERVICE);

let admin: SupabaseClient | null = null;

/** Server-only client with full access. Never send this key to the browser. */
export function adminDb(): SupabaseClient | null {
  if (!dbEnabled) return null;
  admin ??= createClient(URL!, SERVICE!, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

/** A client acting as the signed-in student (row level security applies). */
export function userDb(accessToken: string): SupabaseClient | null {
  if (!dbEnabled) return null;
  return createClient(URL!, ANON!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

export function isNdEmail(email: string | undefined | null): boolean {
  return Boolean(email && /^[^@\s]+@nd\.edu$/i.test(email.trim()));
}

/** Notre Dame students, plus anyone on the admin list (so Shane can still see stats with a personal email after graduating). */
export function canSignIn(email: string | undefined | null): boolean {
  return isNdEmail(email) || isAdmin(email);
}

export function isAdmin(email: string | undefined | null): boolean {
  const admins = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return Boolean(email && admins.includes(email.toLowerCase()));
}

function bearer(req: Request): string | null {
  const h = req.headers.get("authorization") ?? "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1] : null;
}

/** The signed-in Notre Dame student (or admin) making this request, or null. */
export async function currentUser(req: Request): Promise<{ user: User; token: string } | null> {
  const token = bearer(req);
  const db = adminDb();
  if (!token || !db) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user || !canSignIn(data.user.email)) return null;
  return { user: data.user, token };
}

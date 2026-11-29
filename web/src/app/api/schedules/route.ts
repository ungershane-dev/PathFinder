import { NextResponse } from "next/server";
import { currentUser, userDb } from "@/lib/server/db";
import { logEvent } from "@/lib/server/events";

const SIGN_IN = NextResponse.json({ error: "Sign in with your Notre Dame Google account to save schedules." }, { status: 401 });

export async function GET(req: Request) {
  const who = await currentUser(req);
  if (!who) return SIGN_IN;
  const db = userDb(who.token)!;
  const { data, error } = await db
    .from("saved_schedules")
    .select("id, term, title, request, crns, created_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return NextResponse.json({ error: "Couldn't load your saved schedules." }, { status: 500 });
  return NextResponse.json({ schedules: data });
}

export async function POST(req: Request) {
  const who = await currentUser(req);
  if (!who) return SIGN_IN;
  const body = await req.json().catch(() => null);
  const crns = Array.isArray(body?.crns) ? body.crns.filter((c: unknown) => typeof c === "string" && /^\d{5}$/.test(c)) : [];
  if (!crns.length || typeof body?.term !== "string") {
    return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
  }
  const db = userDb(who.token)!;
  const { data, error } = await db
    .from("saved_schedules")
    .insert({
      user_id: who.user.id,
      term: body.term.slice(0, 10),
      title: String(body.title ?? "My schedule").slice(0, 80),
      request: body.request ?? {},
      crns: crns.slice(0, 12),
    })
    .select("id")
    .single();
  if (error) return NextResponse.json({ error: "Couldn't save this schedule." }, { status: 500 });
  await logEvent("schedule_saved", String(body.anonId ?? "unknown").slice(0, 64), who.user.id, { classes: crns.length });
  return NextResponse.json({ id: data.id });
}

export async function DELETE(req: Request) {
  const who = await currentUser(req);
  if (!who) return SIGN_IN;
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Which schedule?" }, { status: 400 });
  const db = userDb(who.token)!;
  const { error } = await db.from("saved_schedules").delete().eq("id", id);
  if (error) return NextResponse.json({ error: "Couldn't delete that schedule." }, { status: 500 });
  return new NextResponse(null, { status: 204 });
}

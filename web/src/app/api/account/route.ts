import { NextResponse } from "next/server";
import { adminDb, currentUser, canSignIn, userDb } from "@/lib/server/db";
import { cleanAnonId, logEvent } from "@/lib/server/events";

// Called right after Google sign-in: records the profile, or rejects non-ND accounts.
export async function POST(req: Request) {
  const db = adminDb();
  if (!db) return NextResponse.json({ error: "Sign-in isn't set up yet." }, { status: 503 });
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const { data } = await db.auth.getUser(token);
  if (!data.user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!canSignIn(data.user.email)) {
    // Not a Notre Dame account: remove it so nothing is kept.
    await db.auth.admin.deleteUser(data.user.id);
    return NextResponse.json({ error: "PathFinder is for Notre Dame students. Sign in with your @nd.edu Google account." }, { status: 403 });
  }
  await db.from("profiles").upsert({ id: data.user.id, email: data.user.email!.toLowerCase() });
  const body = await req.json().catch(() => ({}));
  await logEvent("sign_in", cleanAnonId(body?.anonId), data.user.id);
  return NextResponse.json({ email: data.user.email });
}

// "Delete my data"
export async function DELETE(req: Request) {
  const who = await currentUser(req);
  if (!who) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const { error } = await userDb(who.token)!.rpc("delete_my_account");
  if (error) return NextResponse.json({ error: "Couldn't delete your account. Try again." }, { status: 500 });
  return new NextResponse(null, { status: 204 });
}

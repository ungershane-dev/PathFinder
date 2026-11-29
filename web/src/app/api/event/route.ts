import { NextResponse } from "next/server";
import { currentUser } from "@/lib/server/db";
import { CLIENT_EVENTS, cleanAnonId, cleanProps, logEvent } from "@/lib/server/events";

// Small beacon the page sends for things like "opened a class in PATH".
export async function POST(req: Request) {
  let body: { name?: string; anonId?: string; props?: unknown };
  try {
    body = await req.json();
  } catch {
    return new NextResponse(null, { status: 204 });
  }
  const name = CLIENT_EVENTS.find((e) => e === body.name);
  if (!name) return new NextResponse(null, { status: 204 });
  const who = await currentUser(req);
  await logEvent(name, cleanAnonId(body.anonId), who?.user.id ?? null, cleanProps(body.props));
  return new NextResponse(null, { status: 204 });
}

import "server-only";
import { adminDb } from "./db";

// Usage tracking. Records actions only (what kind of thing happened), never
// what a student typed or which courses they've taken.

export const CLIENT_EVENTS = [
  "page_view",
  "path_click",
  "rmp_click",
  "copy_crns",
  "transcript_added",
  "transcript_removed",
  "option_viewed",
  "chip_removed",
  "sign_in",
  "schedule_saved",
  "start_over",
  "plan_viewed",
  "mic_used",
  "screenshot_attached",
  "class_locked",
  "class_unlocked",
  "class_shuffled",
  "shuffle_all",
  "shuffle_undo",
  "no_classes_available",
  "class_details",
] as const;

export type EventName = (typeof CLIENT_EVENTS)[number] | "plan_request" | "ai_limited";

type Props = Record<string, string | number | boolean | null>;

/** Keep only small scalar values so nothing personal or bulky slips into the log. */
export function cleanProps(input: unknown): Props {
  const out: Props = {};
  if (!input || typeof input !== "object") return out;
  for (const [k, v] of Object.entries(input as Record<string, unknown>).slice(0, 12)) {
    if (!/^[a-z_]{1,30}$/.test(k)) continue;
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "boolean" || v === null) out[k] = v;
    else if (typeof v === "string" && v.length <= 40) out[k] = v;
  }
  return out;
}

export function cleanAnonId(id: unknown): string {
  return typeof id === "string" && /^[a-z0-9-]{8,64}$/i.test(id) ? id : "unknown";
}

export async function logEvent(name: EventName, anonId: string, userId: string | null, props: Props = {}) {
  const db = adminDb();
  if (!db) return;
  try {
    await db.from("events").insert({ name, anon_id: anonId, user_id: userId, props });
  } catch (err) {
    console.error("event log failed", err); // tracking must never break the app
  }
}

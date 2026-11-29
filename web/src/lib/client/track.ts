"use client";

// Anonymous usage tracking: a random id kept in this browser, plus small
// "this happened" events. No names, course history or typed text.

let memoryId: string | null = null;
let authToken: string | null = null;

export function setTrackingToken(token: string | null) {
  authToken = token;
}

export function anonId(): string {
  try {
    let id = window.localStorage.getItem("pathfinder.anon");
    if (!id) {
      id = crypto.randomUUID();
      window.localStorage.setItem("pathfinder.anon", id);
    }
    return id;
  } catch {
    memoryId ??= typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()).slice(2);
    return memoryId;
  }
}

export function authHeaders(): Record<string, string> {
  return authToken ? { Authorization: `Bearer ${authToken}` } : {};
}

export function track(name: string, props: Record<string, string | number | boolean | null> = {}) {
  try {
    void fetch("/api/event", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ name, anonId: anonId(), props }),
    }).catch(() => {});
  } catch {
    // never let tracking break the page
  }
}

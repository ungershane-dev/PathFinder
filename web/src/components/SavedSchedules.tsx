"use client";

import { useEffect, useState } from "react";
import type { PlanRequest } from "@/lib/request";
import { useAuth } from "./AuthProvider";

interface Saved {
  id: string;
  term: string;
  title: string;
  request: PlanRequest;
  crns: string[];
  created_at: string;
}

export function SavedSchedules({ onOpen, refreshKey }: { onOpen: (r: PlanRequest) => void; refreshKey: number }) {
  const { email, token } = useAuth();
  const [items, setItems] = useState<Saved[] | null>(null);

  useEffect(() => {
    if (!token) return; // signed out: the list is hidden below
    fetch("/api/schedules", { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : { schedules: [] }))
      .then((j) => setItems(j.schedules ?? []))
      .catch(() => setItems([]));
  }, [token, refreshKey]);

  if (!email || !items || !items.length) return null;

  return (
    <section id="saved" className="mt-10">
      <h2 className="mb-3 text-sm font-semibold">Your saved schedules</h2>
      <ul className="divide-y divide-line rounded-lg border border-line bg-white">
        {items.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <div>
              <p className="font-medium">{s.title}</p>
              <p className="tabular text-xs text-muted">
                {s.crns.length} classes, CRNs {s.crns.join(", ")}
              </p>
            </div>
            <div className="flex gap-3">
              <button type="button" className="text-lake hover:underline" onClick={() => onOpen(s.request)}>
                Open
              </button>
              <button
                type="button"
                className="text-muted hover:text-warn"
                onClick={async () => {
                  await fetch(`/api/schedules?id=${encodeURIComponent(s.id)}`, {
                    method: "DELETE",
                    headers: { Authorization: `Bearer ${token}` },
                  });
                  setItems((list) => (list ?? []).filter((x) => x.id !== s.id));
                }}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

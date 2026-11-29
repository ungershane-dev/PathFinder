"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";

interface Stats {
  totals: Record<string, number>;
  daily: Record<string, number | string>[];
}

const LABELS: Record<string, string> = {
  signed_up_students: "Students signed up",
  visitors_7d: "Visitors, last 7 days",
  visitors_30d: "Visitors, last 30 days",
  plan_requests_7d: "Requests, last 7 days",
  schedules_built_7d: "Schedules built, last 7 days",
  path_clicks_7d: "Opened in PATH, last 7 days",
  saved_schedules: "Saved schedules",
  ai_requests_30d: "AI requests, last 30 days",
};

const COLUMNS: [string, string][] = [
  ["day", "Day"],
  ["visitors", "Visitors"],
  ["plan_requests", "Requests"],
  ["schedules_built", "Schedules"],
  ["path_clicks", "PATH clicks"],
  ["transcripts_added", "Transcripts"],
  ["sign_ins", "Sign-ins"],
];

export default function Admin() {
  const { enabled, email, token, signIn } = useAuth();
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    fetch("/api/admin/stats", { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "Couldn't load stats.");
        setStats(j);
      })
      .catch((e) => setError(e.message));
  }, [token]);

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <Link href="/" className="text-lg font-bold tracking-tight">
        Path<span className="text-lake">Finder</span>
      </Link>
      <h1 className="mb-8 mt-8 text-3xl font-bold tracking-tight">Usage</h1>

      {!enabled && <p>Stats need the database. Add the Supabase settings first.</p>}
      {enabled && !email && (
        <button type="button" onClick={() => signIn({ anyAccount: true })} className="text-lake hover:underline">
          Sign in to see stats
        </button>
      )}
      {error && <p className="text-warn">{error}</p>}

      {stats && (
        <>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-4">
            {Object.entries(LABELS).map(([key, label]) => (
              <div key={key}>
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="tabular text-3xl font-bold">{(stats.totals[key] ?? 0).toLocaleString()}</dd>
              </div>
            ))}
          </dl>

          <h2 className="mb-3 mt-12 font-semibold">By day</h2>
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="tabular w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-muted">
                  {COLUMNS.map(([, l]) => (
                    <th key={l} className="px-3 py-2 font-medium">
                      {l}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stats.daily.map((row) => (
                  <tr key={String(row.day)} className="border-b border-line/60 last:border-0">
                    {COLUMNS.map(([k]) => (
                      <td key={k} className="px-3 py-2">
                        {String(row[k] ?? 0)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}

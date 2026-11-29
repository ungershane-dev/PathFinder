"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "./AuthProvider";

export function AccountMenu() {
  const { enabled, email, error, signIn, signOut, deleteAccount } = useAuth();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);

  if (!enabled) return null;

  if (!email) {
    return (
      <div className="text-right">
        <button type="button" onClick={() => signIn()} className="text-sm font-medium text-lake hover:underline">
          Sign in with your ND account
        </button>
        {error && <p className="mt-1 max-w-xs text-xs text-warn">{error}</p>}
      </div>
    );
  }

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="text-sm text-muted hover:text-ink"
      >
        {email.replace(/@nd\.edu$/i, "")} ▾
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-64 rounded-lg border border-line bg-white p-2 text-sm shadow-lg">
          <Link href="/#saved" className="block rounded px-3 py-2 hover:bg-paper" onClick={() => setOpen(false)}>
            Saved schedules
          </Link>
          <button type="button" onClick={signOut} className="block w-full rounded px-3 py-2 text-left hover:bg-paper">
            Sign out
          </button>
          {!confirming ? (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="block w-full rounded px-3 py-2 text-left text-warn hover:bg-paper"
            >
              Delete my data
            </button>
          ) : (
            <div className="rounded bg-paper p-3">
              <p className="mb-2">This deletes your account and saved schedules. It can&apos;t be undone.</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await deleteAccount();
                    setConfirming(false);
                    setOpen(false);
                  }}
                  className="rounded bg-warn px-3 py-1.5 font-medium text-white"
                >
                  Delete everything
                </button>
                <button type="button" onClick={() => setConfirming(false)} className="rounded px-3 py-1.5">
                  Keep it
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { anonId, setTrackingToken, track } from "@/lib/client/track";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

interface AuthState {
  enabled: boolean; // false until Supabase is configured AND Google sign-in is switched on
  email: string | null;
  token: string | null;
  error: string | null;
  /** anyAccount: let the Google chooser show non-ND accounts (the stats page, for admins with a personal email). */
  signIn: (opts?: { anyAccount?: boolean }) => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<boolean>;
}

const AuthContext = createContext<AuthState>({
  enabled: false,
  email: null,
  token: null,
  error: null,
  signIn: async () => {},
  signOut: async () => {},
  deleteAccount: async () => false,
});

export const useAuth = () => useContext(AuthContext);

// Sign-in buttons stay hidden until Google sign-in is set up in Supabase.
// To turn them on: add NEXT_PUBLIC_GOOGLE_SIGNIN = on in Vercel, then redeploy.
const SIGN_IN_READY = process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "on";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const supabase: SupabaseClient | null = useMemo(() => (URL && ANON ? createClient(URL, ANON) : null), []);
  const [email, setEmail] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    track("page_view", { path: window.location.pathname.slice(0, 40) });
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let verifiedFor: string | null = null;

    async function apply(accessToken: string | null, userEmail: string | null) {
      if (!accessToken || !userEmail) {
        setEmail(null);
        setToken(null);
        setTrackingToken(null);
        return;
      }
      if (verifiedFor !== accessToken) {
        verifiedFor = accessToken;
        const res = await fetch("/api/account", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ anonId: anonId() }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          setError(body.error ?? "Couldn't sign you in.");
          await supabase!.auth.signOut();
          return;
        }
      }
      setError(null);
      setEmail(userEmail);
      setToken(accessToken);
      setTrackingToken(accessToken);
    }

    supabase.auth.getSession().then(({ data }) => apply(data.session?.access_token ?? null, data.session?.user.email ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      void apply(session?.access_token ?? null, session?.user.email ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, [supabase]);

  const signIn = useCallback(async (opts?: { anyAccount?: boolean }) => {
    if (!supabase) return;
    const anyAccount = opts?.anyAccount === true; // a click event passed as opts doesn't count
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: anyAccount ? window.location.href : window.location.origin,
        queryParams: anyAccount ? { prompt: "select_account" } : { hd: "nd.edu", prompt: "select_account" },
      },
    });
  }, [supabase]);

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut();
  }, [supabase]);

  const deleteAccount = useCallback(async () => {
    if (!token) return false;
    const res = await fetch("/api/account", { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) {
      await supabase?.auth.signOut();
      try {
        window.localStorage.removeItem("pathfinder.history.v1");
      } catch {}
    }
    return res.ok;
  }, [supabase, token]);

  return (
    <AuthContext.Provider value={{ enabled: Boolean(supabase) && SIGN_IN_READY, email, token, error, signIn, signOut, deleteAccount }}>
      {children}
    </AuthContext.Provider>
  );
}

import { publicOnly } from "./public-catalog";
import {provisionalUser} from "./provisional-auth";
/**
 * Velnox API Client
 *
 * Provides useAction, useGet, usePost equivalents that call
 * the Express backend API.
 *
 * Auth is cookie-based (httpOnly JWT). No tokens in localStorage.
 */
import { useCallback, useEffect, useState } from "react";

// ─── API Base URL ───────────────────────────────────────────────────────────

import { apiBaseUrl as API_BASE, authBaseUrl as AUTH_BASE, firstPartyAuth, qaAuthOnly, buyerQaCommerce } from "./sites";

// ─── Types ──────────────────────────────────────────────────────────────────

export interface ApiUser {
  id: string;
  accountType?: "marketplace";
  emailVerified?: boolean;
  _id?: string; // backward compat alias for id
  name: string | null;
  email: string | null;
  phone: string | null;
  role: string;
  department: string | null;
  avatarUrl: string | null;
  image?: string | null; // backward compat alias for avatarUrl
  coverUrl: string | null;
  mustChangePassword?: boolean;
  /**
   * Effective VelCenter permission codes (`audit.view`, `staff.manage`, …).
   * owner/admin hold every code in the catalog; `staff` hold what was granted.
   * Used to hide tabs/actions the backend would reject — hiding is UX, the
   * endpoint is the boundary.
   */
  permissions?: string[];
  createdAt: number;
}

/**
 * The one VelCenter permission rule, shared by the session helper below and by
 * the pure tab-policy function in VelCenter: `owner`/`admin` hold every code
 * implicitly and `staff` hold what was granted — exactly the rule
 * `backend/lib/permissions.ts` applies. Mirror only; every endpoint re-checks.
 */
export function roleHoldsPermission(
  role: string | null | undefined,
  permissions: readonly string[] | null | undefined,
  code: string,
): boolean {
  if (role === "owner" || role === "admin") return true;
  return Array.isArray(permissions) && permissions.includes(code);
}

/** Does this signed-in user hold a VelCenter permission code? */
export function userHasPermission(user: ApiUser | null | undefined, code: string): boolean {
  return roleHoldsPermission(user?.role, user?.permissions, code);
}

interface AuthState {
  isLoading: boolean;
  isAuthenticated: boolean;
  user: ApiUser | null;
}

// ─── Cookie-only browser sessions ─────────────────────────────────────────
// Retain compatibility names for old callers, but never expose or store a JWT.
// Production web auth is first-party only; other clients have their own transport.
const ACCESS_TOKEN_KEY = "velnox_access_token";
const REFRESH_TOKEN_KEY = "velnox_refresh_token";
export function getStoredAccessToken(): string | null { return null; }
export function getStoredRefreshToken(): string | null { return null; }
export function setAuthTokens(_accessToken: string, _refreshToken?: string | null): void {
  clearAuthTokens();
}
export function clearAuthTokens(): void {
  try {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch { /* storage unavailable */ }
}
/** Remove legacy query-token parameters but never consume them as credentials. */
export function checkAndConsumeUrlToken(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has("token") || url.searchParams.has("refresh_token")) {
      url.searchParams.delete("token");
      url.searchParams.delete("refresh_token");
      window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
    }
  } catch { /* no browser history */ }
  return false;
}
clearAuthTokens();
checkAndConsumeUrlToken();

// ─── Auth Context (singleton) ───────────────────────────────────────────────

let authState: AuthState = { isLoading: true, isAuthenticated: false, user: null };
let authListeners: Array<() => void> = [];
let authInitPromise: Promise<void> | null = null; // singleton init guard

function notifyAuthListeners() {
  authListeners.forEach((l) => l());
}

let refreshInFlight: Promise<boolean> | null = null;
export async function tryRefreshToken(): Promise<boolean> {
  if (authState.user?.accountType==="marketplace" || !firstPartyAuth || publicOnly || (qaAuthOnly && !buyerQaCommerce)) return false;
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch(`${AUTH_BASE}/auth/refresh`, {
          method: "POST", credentials: "include", redirect: "error",
          headers: { "Content-Type": "application/json" }, body: "{}",
        });
        return res.ok && (await res.json())?.success === true;
      } catch { return false; }
    })().finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

async function fetchCurrentUser(): Promise<ApiUser | null> {
  if(typeof window!=="undefined"&&window.location.origin==="https://velshop.pages.dev"&&new URLSearchParams(window.location.search).get("qa")!=="1"){
    try{
      const response=await fetch("/api/auth/provisional/me",{credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)});
      const u=response.ok?provisionalUser(await response.json()):null;
      if(u?.accountType==="marketplace")return {id:u.accountId,_id:u.accountId,name:u.name,email:u.email,role:"customer",phone:null,department:null,avatarUrl:null,coverUrl:null,createdAt:0,accountType:"marketplace",emailVerified:u.emailVerified};
      // An active primary system never falls through to a different account.
      const r=await fetch("/api/auth/provisional/status",{cache:"no-store",credentials:"same-origin",redirect:"error",signal:AbortSignal.timeout(10000)});
      const status=r.ok?await r.json():null;
      if(status?.success===true&&status.data?.accountType==="marketplace")return null;
    }catch{return null;}
  }
  if (!firstPartyAuth || publicOnly || (qaAuthOnly && !buyerQaCommerce)) return null;
  try {
    const token = getStoredAccessToken();
    const headers: Record<string, string> = {};
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    const res = await fetch(`${AUTH_BASE}/auth/me`, {
      credentials: "include",
      headers,
    });
    if (!res.ok) {
      if (res.status === 401) {
        const refreshed = await tryRefreshToken();
        if (refreshed) {
          const retryToken = getStoredAccessToken();
          const retryHeaders: Record<string, string> = retryToken ? { Authorization: `Bearer ${retryToken}` } : {};
          const retryRes = await fetch(`${AUTH_BASE}/auth/me`, {
            credentials: "include",
            headers: retryHeaders,
          });
          if (retryRes.ok) {
            const json = await retryRes.json();
            const raw = json?.data?.user ?? json?.data ?? json?.user ?? json;
            if ((raw?.id || raw?._id) && (!buyerQaCommerce || (json?.success===true && raw.role==="customer"))) {
              return {
                id: raw.id ?? raw._id,
                _id: raw.id ?? raw._id,
                name: raw.name ?? null,
                email: raw.email ?? null,
                phone: raw.phone ?? null,
                role: raw.role ?? "customer",
                department: raw.department ?? null,
                avatarUrl: raw.avatar ?? raw.avatarUrl ?? null,
                image: raw.avatar ?? raw.avatarUrl ?? null,
                coverUrl: raw.coverUrl ?? null,
                mustChangePassword: raw.mustChangePassword === true,
                permissions: Array.isArray(raw.permissions)
                  ? raw.permissions.filter((code: unknown): code is string => typeof code === "string")
                  : [],
                createdAt: raw.created_at ?? raw.createdAt ?? 0,
              };
            }
          }
        }
        if (token) clearAuthTokens();
      }
      return null;
    }
    const json = await res.json();
    // Backend returns { success: true, data: user } or { success: true, data: { user } }
    const raw = json?.data?.user ?? json?.data ?? json?.user ?? json;
    if ((!raw?.id && !raw?._id) || (buyerQaCommerce && (json?.success!==true || raw.role!=="customer"))) return null;
    return {
      id: raw.id ?? raw._id,
      _id: raw.id ?? raw._id,
      name: raw.name ?? null,
      email: raw.email ?? null,
      phone: raw.phone ?? null,
      role: raw.role ?? "customer",
      department: raw.department ?? null,
      avatarUrl: raw.avatar ?? raw.avatarUrl ?? null,
      image: raw.avatar ?? raw.avatarUrl ?? null,
      coverUrl: raw.coverUrl ?? null,
      // Drives VelCenter's force-password-change gate (spec §10).
      mustChangePassword: raw.mustChangePassword === true,
      // VelCenter permission codes — see `userHasPermission` below.
      permissions: Array.isArray(raw.permissions)
        ? raw.permissions.filter((code: unknown): code is string => typeof code === "string")
        : [],
      createdAt: raw.created_at ?? raw.createdAt ?? 0,
    };
  } catch {
    return null;
  }
}

/**
 * Initialize auth state (call once at app startup).
 * Uses a singleton promise so concurrent calls share the same fetch.
 */
export async function initAuth(): Promise<void> {
  checkAndConsumeUrlToken();
  if (authInitPromise) return authInitPromise;

  authInitPromise = (async () => {
    const user = await fetchCurrentUser();
    authState = {
      isLoading: false,
      isAuthenticated: !!user,
      user,
    };
    notifyAuthListeners();
  })();

  return authInitPromise;
}

/** Get current auth state (synchronous) */
export function getAuthState(): AuthState {
  return authState;
}

/** Subscribe to auth state changes */
export function onAuthChange(listener: () => void): () => void {
  authListeners.push(listener);
  return () => {
    authListeners = authListeners.filter((l) => l !== listener);
  };
}

/**
 * Force-refetch the current user from the backend.
 * Call this after profile mutations (avatar/cover/name update)
 * so the global auth state reflects the changes.
 */
export async function refetchCurrentUser(): Promise<ApiUser | null> {
  const user = await fetchCurrentUser();
  authState = {
    isLoading: false,
    isAuthenticated: !!user,
    user,
  };
  notifyAuthListeners();
  return user;
}

/**
 * Google OAuth sign-in (redirect-based).
 *
 * The actual Google flow is browser-redirect only:
 * 1. window.location.href → /auth/google?returnTo=... (GET, backend redirects to Google)
 * 2. Google → /auth/google/callback (GET, backend creates session + redirects to frontend)
 *
 * The Auth page (Auth.tsx) handles this via window.location.href directly.
 * This function is NOT used for the redirect flow — it exists only for
 * programmatic use-cases where the caller needs to trigger sign-in without
 * a full page reload (e.g., popup flow). In practice the Auth page handles everything.
 */
export async function signInWithGoogle(_code?: string): Promise<ApiUser> {
  // Google OAuth is redirect-based in Velnox. The backend exposes GET /auth/google
  // which redirects to Google. The frontend (Auth.tsx) does window.location.href =
  // to start the flow. This function is a no-op placeholder — callers should
  // use the redirect approach instead.
  throw new Error("Use redirect-based Google sign-in: window.location.href = apiUrl + '/auth/google?returnTo=...'");
}

/** Sign out only after the server confirms revocation and clears cookies. */
export async function signOut(): Promise<void> {
  clearAuthTokens();
  if (firstPartyAuth) {
    const url=authState.user?.accountType==="marketplace"?"/api/auth/provisional/logout":`${AUTH_BASE}/auth/logout`;
    const res = await fetch(url, {
      method: "POST", credentials: "include", redirect:"error",
      headers: {"Content-Type":"application/json"}, body:"{}",
    });
    if (!res.ok || (await res.json().catch(()=>null))?.success!==true)
      throw new Error("ไม่สามารถยืนยันการออกจากระบบได้ กรุณาลองอีกครั้ง");
  }
  authState = { isLoading: false, isAuthenticated: false, user: null };
  authInitPromise = null;
  try { sessionStorage.removeItem("velnox.googleAuthStart"); } catch {}
  notifyAuthListeners();
}

// ─── React Hooks ────────────────────────────────────────────────────────────

/**
 * useAuth — React hook for authentication state
 */
export function useAuth() {
  const [state, setState] = useState<AuthState>(authState);

  useEffect(() => {
    // If auth hasn't been initialized yet, or token exists but not authenticated, fetch now
    if ((publicOnly || (qaAuthOnly && !buyerQaCommerce)) && !(typeof window!=="undefined"&&window.location.origin==="https://velshop.pages.dev")) return;
    const hasToken = getStoredAccessToken() !== null;
    if (authState.isLoading || (!authState.isAuthenticated && hasToken)) {
      initAuth().then(() => setState({ ...authState }));
    }
    return onAuthChange(() => setState({ ...authState }));
  }, []);

  return {
    isLoading: publicOnly || (qaAuthOnly && !buyerQaCommerce) ? false : state.isLoading,
    isAuthenticated: !publicOnly && (!qaAuthOnly || buyerQaCommerce) && state.isAuthenticated,
    user: publicOnly || (qaAuthOnly && !buyerQaCommerce) ? null : state.user,
    signIn: async () => { throw new Error("Use redirect-based sign-in"); },
    signOut,
  };
}

// ─── API Fetch Helpers ──────────────────────────────────────────────────────

export async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  // Strip /api prefix if present — API_BASE already includes it
  const p = path.startsWith("/api") ? path.slice(4) : path;
  const token = getStoredAccessToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options?.headers as Record<string, string>),
  };
  const base = p.startsWith("/auth/") ? AUTH_BASE : API_BASE;
  const res = await fetch(`${base}${p}`, {
    credentials: "include",
    ...options,
    headers,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({ error: "Request failed" }));
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return res.json();
}

/**
 * useAction — returns a callable function that makes a POST to the API.
 */
export function useAction<TArgs, TResult>(path: string) {
  return useCallback(async (args?: TArgs) => {
    return apiFetch<TResult>(path, {
      method: "POST",
      body: args ? JSON.stringify(args) : undefined,
    });
  }, [path]);
}

/**
 * useGet — returns data and loading state for a GET endpoint.
 */
export function useGet<T>(path: string, enabled = true) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    apiFetch<T>(path)
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message);
          setLoading(false);
        }
      });

    return () => { cancelled = true; };
  }, [path, enabled]);

  return { data, loading, error };
}

/**
 * usePost — returns a callable function for POST endpoints.
 */
export function usePost<TArgs, TResult>(path: string) {
  return useCallback(async (args: TArgs) => {
    return apiFetch<TResult>(path, {
      method: "POST",
      body: JSON.stringify(args),
    });
  }, [path]);
}

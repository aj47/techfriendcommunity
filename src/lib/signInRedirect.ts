import { useLocation } from "react-router-dom";

// Signing in leaves the SPA entirely — the OAuth round trip comes back as a
// fresh page load — so "where I was" cannot live in router state or a React
// ref. It travels as a `next` query param on /signin, and from there as
// Convex Auth's `redirectTo`, which the provider flow carries across the
// handshake and applies to the final redirect.

// Someone who opened /signin directly has no page to go back to; the profile
// is the useful landing spot, and it is where a brand-new account has to go
// anyway to pick a handle.
export const SIGN_IN_FALLBACK = "/settings";

type Loc = { pathname: string; search: string };

// Only same-origin, path-only destinations. A value starting with "//" (or
// "/\", which browsers normalise to the same thing) is a protocol-relative
// URL, so it would send someone to another host entirely — an open redirect
// wearing a leading slash.
function samePathOnly(raw: string | null): string | null {
  if (!raw || raw[0] !== "/") return null;
  if (raw[1] === "/" || raw[1] === "\\") return null;
  return raw;
}

/** The href for a "Sign in" link that should come back to the current page. */
export function signInHref(location: Loc): string {
  const from = `${location.pathname}${location.search}`;
  // Bouncing /signin back to itself would strand the loop; so would sending
  // someone to a page they only saw because they were signed out.
  if (from.startsWith("/signin")) return "/signin";
  return `/signin?next=${encodeURIComponent(from)}`;
}

/** Where sign-in should land, read off /signin's own query string. */
export function signInDestination(search: string): string {
  return samePathOnly(new URLSearchParams(search).get("next")) ?? SIGN_IN_FALLBACK;
}

/** Hook form of {@link signInHref}, for the "Sign in" links scattered around. */
export function useSignInHref(): string {
  return signInHref(useLocation());
}

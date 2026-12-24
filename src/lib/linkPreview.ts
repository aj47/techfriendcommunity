// Shared-link helpers for the resources list.

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    // Stored URLs are normalized on write, so this should always parse — but it
    // runs during render, and one bad row would take the page down.
    return url;
  }
}

// A headline for a link with no title. Nothing fetches the page, so most links
// have none: showing the raw URL puts "https://" and a query string in the
// strongest text on the row, where the readable part — host and path — is what
// actually says what the link is.
export function prettyUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = decodeURI(u.pathname).replace(/\/+$/, "");
    return `${u.hostname.replace(/^www\./, "")}${path}`;
  } catch {
    return url;
  }
}

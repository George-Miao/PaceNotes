// Separate from the HttpOnly session. This value never grants server access.
export function offlineCookieName(secure: boolean) {
  return `${secure ? "__Host-" : ""}pacenotes-offline`;
}

export function offlineKey(): string | null {
  const prefix = `${offlineCookieName(location.protocol === "https:")}=`;
  for (const field of document.cookie.split(";")) {
    const part = field.trim();
    if (!part.startsWith(prefix)) continue;
    const key = part.slice(prefix.length);
    return /^[a-f0-9]{64}$/.test(key) ? key : null;
  }
  return null;
}

export function hostAllowed(input: string, allowedHosts: string[]): boolean {
  let url: URL;
  try {
    url = input.includes('://')
      ? new URL(input)
      : new URL('https://' + input);
  } catch {
    return false;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return false;
  }

  const host = url.hostname.toLowerCase();

  return allowedHosts.some((allowed) => {
    const pattern = allowed.toLowerCase();
    if (pattern.startsWith('*.')) {
      const suffix = pattern.slice(2);
      // Wildcard matches subdomains only, never the bare domain itself.
      return host !== suffix && host.endsWith('.' + suffix);
    }
    return host === pattern;
  });
}

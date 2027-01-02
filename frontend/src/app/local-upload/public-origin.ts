/** Never derive externally stored media URLs from untrusted Host in deployed mode. */
export function resolvePublicOrigin(requestOrigin: string, configured?: string, production = false): string {
  if (production && !configured) throw new Error('FRONTEND_PUBLIC_ORIGIN required');
  const url = new URL(configured || requestOrigin);
  if (!['https:', 'http:'].includes(url.protocol) || (production && url.protocol !== 'https:') ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Invalid frontend origin');
  }
  return url.origin;
}

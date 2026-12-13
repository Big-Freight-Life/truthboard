export function isLoopbackHost(host: string | undefined): boolean {
  return host !== undefined && ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host.toLowerCase());
}

export function isLocalSkeletonAvailable(
  mode: string | undefined,
  localOnly: string | undefined,
  host: string | undefined,
): boolean {
  return mode === 'development' && localOnly === '1' && isLoopbackHost(host);
}

export function contentSecurityPolicy(nonce: string, isDevelopment: boolean): string {
  const scriptPolicy = `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDevelopment ? " 'unsafe-eval'" : ''}`;
  const stylePolicy = isDevelopment
    ? "style-src 'self' 'unsafe-inline'"
    : `style-src 'self' 'nonce-${nonce}'`;

  return [
    "default-src 'self'",
    scriptPolicy,
    stylePolicy,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${isDevelopment ? ' ws: wss:' : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function staticSecurityHeaders(isProduction: boolean): { key: string; value: string }[] {
  const headers = [
    { key: 'Content-Security-Policy', value: "default-src 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'" },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-DNS-Prefetch-Control', value: 'off' },
  ];
  if (isProduction) {
    headers.push({ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' });
  }
  return headers;
}

import { NextResponse, type NextRequest } from 'next/server';
import { contentSecurityPolicy, isLocalSkeletonAvailable } from './security-headers';

export function proxy(request: NextRequest) {
  if (!isLocalSkeletonAvailable(process.env.NODE_ENV, process.env.TRUTHBOARD_LOCAL_ONLY, request.nextUrl.hostname)) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const csp = contentSecurityPolicy(nonce, process.env.NODE_ENV === 'development', process.env.NEXT_PUBLIC_CONVEX_URL);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Content-Security-Policy', csp);
  requestHeaders.set('x-nonce', nonce);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};

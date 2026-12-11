import { NextResponse } from 'next/server';
import { notesViewRoute, viewCookie } from './lib/android-notes-view.js';
import { auth } from './auth.js';
import { isSameOriginRequest, requiresSameOriginCheck } from './lib/request-origin.js';
import { loginReturn } from './lib/oge-login-return.js';
import { applySecurityHeaders, securityHeaderEntries } from './lib/security-headers.js';

const PUBLIC_PATHS = new Set(['/register', '/tutorial', '/downloads/ogefloat.zip', '/ogenotes', '/privacy', '/terms', '/support', '/style.css', '/extra.css', '/news.css', '/favicon.svg', '/oge-favicon.png', '/oge-pwa-icon.png', '/oge-social-sharing.png', '/robots.txt', '/manifest.webmanifest', '/oge-apple-touch-icon.png']);

function secure(response, nonce) {
  return applySecurityHeaders(response, nonce);
}

function nextWithNonce(request) {
  // Next.js reads the nonce from the request CSP and attaches it to
  // framework-generated scripts. Only the report-only header is sent to browsers.
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy',
    securityHeaderEntries(nonce).find(({ key }) => key.endsWith('Report-Only') || key === 'Content-Security-Policy').value);
  return secure(NextResponse.next({ request: { headers: requestHeaders } }), nonce);
}

export default auth((request) => {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith('/api/auth/')) return secure(NextResponse.next());
  // MCP authenticates individual tool calls with its own scoped bearer grant.
  if (['/api/android/password', '/api/android/exchange', '/api/android/session', '/api/android/notes', '/api/android/notes-view'].includes(pathname)) return secure(NextResponse.next());
  if (pathname === '/.well-known/assetlinks.json' && request.method === 'GET') return secure(NextResponse.next());
  if (pathname === '/android/return' || pathname === '/android/open') return nextWithNonce(request);
  if (pathname === '/mcp') return secure(NextResponse.next());
  // OAuth discovery and token exchange have independent validation, not cookie auth.
  if (request.method === 'GET' && ['/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'].includes(pathname)) return secure(NextResponse.next());
  if (pathname === '/api/chatgpt/token' && request.method === 'POST') return secure(NextResponse.next());
  // Health endpoint authenticates a separate monitor bearer token in its route.
  // Do not redirect anonymous monitors to the Google sign-in page.
  if (pathname === '/api/health' && request.method === 'GET') return secure(NextResponse.next());
  // CSP telemetry is sent without a user session and must not redirect to sign-in.
  if (pathname === '/api/csp-report' && request.method === 'POST') return secure(NextResponse.next());
  // The extension endpoint uses a separately validated bearer token, not cookie auth.
  if (pathname === '/api/extension/authorize-exchange' || pathname === '/api/extension/save-link' || pathname === '/api/extension/profile-links' || pathname === '/api/extension/quick-note' || pathname === '/api/extension/vault-note' || pathname === '/api/extension/vault-quick-note' || pathname === '/api/extension/subjects' || pathname === '/api/extension/notes' || pathname === '/api/extension/learning-track' || pathname === '/api/extension/learning-note') return secure(NextResponse.next());
  if (requiresSameOriginCheck(request) && !isSameOriginRequest(request)) {
    return secure(NextResponse.json({ error: 'Cross-origin request blocked.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } }));
  }
  if (request.cookies.has(viewCookie) && notesViewRoute(pathname, request.method)) {
    // Route handlers validate the scoped cookie after the same-origin check.
    return pathname === '/vault/notes' ? nextWithNonce(request) : secure(NextResponse.next());
  }
  const isPublic = PUBLIC_PATHS.has(pathname);
  if (!request.auth && !isPublic) {
    const login = new URL('/register', request.nextUrl.origin);
    if (pathname === '/extension/authorize' || pathname === '/chatgpt/authorize' || pathname === '/android/authorize') login.searchParams.set('extensionReturn', pathname + request.nextUrl.search);
    return secure(NextResponse.redirect(login));
  }
  if (request.auth && pathname === '/register') {
    const resume = request.nextUrl.searchParams.get('extensionReturn');
    const target = loginReturn(resume);
    return secure(NextResponse.redirect(new URL(target, request.nextUrl.origin)));
  }
  if (request.method === 'GET' && !pathname.startsWith('/api/')) return nextWithNonce(request);
  return secure(NextResponse.next());
});

export const config = { matcher: ['/((?!api/auth|_next/static|_next/image|favicon.ico|robots.txt).*)'] };

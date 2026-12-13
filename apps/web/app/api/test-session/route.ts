export const dynamic = 'force-dynamic';

// The stand-in module is imported only on the non-production branch. The bundler replaces
// process.env.NODE_ENV at build time, so a production build drops the import and the module
// (scripts/tests/stand-in-leak.test.mjs proves it by scanning the build output).
function handle(request: Request): Promise<Response> | Response {
  if (process.env.NODE_ENV === 'production') {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  } else {
    return import('../../../lib/session/stand-in').then((standIn) => standIn.handleStandIn(request, process.env));
  }
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;

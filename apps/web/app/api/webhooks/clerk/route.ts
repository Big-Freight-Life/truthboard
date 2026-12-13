import type { NextRequest } from 'next/server';
import { handleClerkWebhook } from '../../../../lib/clerk/webhook';

export const dynamic = 'force-dynamic';

export function POST(request: NextRequest) {
  return handleClerkWebhook(request, process.env);
}

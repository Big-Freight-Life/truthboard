'use client';

import { useMutation } from 'convex/react';
import { useEffect, useRef } from 'react';
import { api } from '../../../../convex/_generated/api';

/**
 * RC1: when the browser sends a Global Privacy Control signal, record it once on the signed-in account (prototype
 * claims.js `noteGpc`). The server keeps one record per account; the ref keeps one page load to one call, StrictMode's
 * double mount included. Recording is best effort: a failure changes nothing on the page.
 */
export function GpcRecorder() {
  const record = useMutation(api.policy.policies.recordGpc);
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    const nav = globalThis.navigator as (Navigator & { globalPrivacyControl?: boolean }) | undefined;
    if (nav?.globalPrivacyControl === true) void record({}).catch(() => undefined);
  }, [record]);
  return null;
}

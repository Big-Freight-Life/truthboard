import type { NextConfig } from 'next';
import { staticSecurityHeaders } from './security-headers';

const nextConfig: NextConfig = {
  // Lets the stand-in leak test build into a throwaway directory (scripts/tests/stand-in-leak.test.mjs).
  distDir: process.env.TRUTHBOARD_DIST_DIR ?? '.next',
  async headers() {
    return [
      {
        source: '/:path*',
        headers: staticSecurityHeaders(process.env.NODE_ENV === 'production'),
      },
    ];
  },
};

export default nextConfig;

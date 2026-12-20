import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // The @rca/* workspace packages ship TypeScript source, not compiled output.
  transpilePackages: [
    '@rca/types',
    '@rca/shared',
    '@rca/validation',
    '@rca/config',
    '@rca/design-tokens',
  ],

  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },

  // Never allow server-only secrets to leak into the client bundle.
  env: {
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  },
};

export default nextConfig;

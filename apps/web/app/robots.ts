import type { MetadataRoute } from 'next';

/**
 * This is an internal staff portal — crawlers have nothing to index
 * (every page already carries `robots: { index: false }`).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      disallow: '/',
    },
  };
}

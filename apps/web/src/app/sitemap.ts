import type { MetadataRoute } from 'next';

const SITE = process.env.NEXT_PUBLIC_SITE_URL || 'https://actfoundations.org';

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = [
    '',
    '/qurbani-in-india',
    '/aqiqah-in-india',
    '/zakat-in-india',
    '/ramadan-in-india',
    '/water-wells-india',
    '/orphan-sponsorship-india',
    '/transparency',
    '/track',
  ];
  return routes.map((route) => ({
    url: `${SITE}${route}`,
    lastModified: new Date(),
    changeFrequency: route === '' ? 'daily' : 'weekly',
    priority: route === '' ? 1 : 0.9,
  }));
}

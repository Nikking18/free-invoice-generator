import { MetadataRoute } from 'next';
import { BLOG_POSTS, getLatestBlogDate, parseBlogDateMs } from '../lib/blogs';
import { COMPARISON_GUIDES, COMPARISONS_LAST_MODIFIED_ISO } from '../lib/comparisons';
import { BUYER_GUIDES, BUYER_GUIDES_LAST_MODIFIED_ISO } from '../lib/buyerGuides';
import { TOOL_PRESETS, TOOL_PRESETS_LAST_MODIFIED_ISO } from '../lib/toolPresets';

export const revalidate = 86400;

function parseBlogDate(raw: string): Date {
  const ms = parseBlogDateMs(raw);
  return ms > 0 ? new Date(ms) : new Date('2026-12-01T00:00:00.000Z');
}

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = 'https://www.freeinvoice.live';

  const blogRoutes: MetadataRoute.Sitemap = BLOG_POSTS.map((post) => ({
    url: `${baseUrl}/blog/${post.slug}`,
    lastModified: parseBlogDate(post.date),
    changeFrequency: 'monthly',
    priority: 0.8,
  }));

  const comparisonRoutes: MetadataRoute.Sitemap = COMPARISON_GUIDES.map((guide) => ({
    url: `${baseUrl}/compare/${guide.slug}`,
    lastModified: new Date(`${guide.lastUpdatedIso}T00:00:00.000Z`),
    changeFrequency: 'monthly',
    priority: 0.85,
  }));

  const answerRoutes: MetadataRoute.Sitemap = BUYER_GUIDES.map((guide) => ({
    url: `${baseUrl}/answers/${guide.slug}`,
    lastModified: new Date(`${guide.lastUpdatedIso}T00:00:00.000Z`),
    changeFrequency: 'monthly',
    priority: 0.85,
  }));

  const toolRoutes: MetadataRoute.Sitemap = TOOL_PRESETS.map((preset) => ({
    url: `${baseUrl}/tools/${preset.slug}`,
    lastModified: new Date(`${preset.lastUpdatedIso}T00:00:00.000Z`),
    changeFrequency: 'monthly',
    priority: 0.85,
  }));

  return [
    {
      url: baseUrl,
      lastModified: new Date('2026-12-24T00:00:00.000Z'),
      changeFrequency: 'weekly',
      priority: 1.0,
    },
    {
      url: `${baseUrl}/builder`,
      lastModified: new Date('2026-12-24T00:00:00.000Z'),
      changeFrequency: 'weekly',
      priority: 0.95,
    },
    {
      url: `${baseUrl}/pricing`,
      lastModified: new Date('2026-12-25T00:00:00.000Z'),
      changeFrequency: 'weekly',
      priority: 0.95,
    },
    {
      url: `${baseUrl}/pricing.md`,
      lastModified: new Date('2026-12-25T00:00:00.000Z'),
      changeFrequency: 'weekly',
      priority: 0.6,
    },
    {
      url: `${baseUrl}/alternatives`,
      lastModified: new Date(`${COMPARISONS_LAST_MODIFIED_ISO}T00:00:00.000Z`),
      changeFrequency: 'monthly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/compare`,
      lastModified: new Date(`${COMPARISONS_LAST_MODIFIED_ISO}T00:00:00.000Z`),
      changeFrequency: 'monthly',
      priority: 0.88,
    },
    ...comparisonRoutes,
    {
      url: `${baseUrl}/answers`,
      lastModified: new Date(`${BUYER_GUIDES_LAST_MODIFIED_ISO}T00:00:00.000Z`),
      changeFrequency: 'monthly',
      priority: 0.9,
    },
    ...answerRoutes,
    {
      url: `${baseUrl}/tools`,
      lastModified: new Date(`${TOOL_PRESETS_LAST_MODIFIED_ISO}T00:00:00.000Z`),
      changeFrequency: 'monthly',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/tools/payment-fee-calculator`,
      lastModified: new Date('2026-12-26T00:00:00.000Z'),
      changeFrequency: 'monthly',
      priority: 0.85,
    },
    ...toolRoutes,
    {
      url: `${baseUrl}/blog`,
      lastModified: getLatestBlogDate(),
      changeFrequency: 'daily',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/privacy`,
      lastModified: new Date('2026-12-22T00:00:00.000Z'),
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${baseUrl}/terms`,
      lastModified: new Date('2026-12-22T00:00:00.000Z'),
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${baseUrl}/refund-policy`,
      lastModified: new Date('2026-12-21T00:00:00.000Z'),
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${baseUrl}/accessibility`,
      lastModified: new Date('2026-12-21T00:00:00.000Z'),
      changeFrequency: 'yearly',
      priority: 0.4,
    },
    {
      url: `${baseUrl}/dpa`,
      lastModified: new Date('2026-12-22T00:00:00.000Z'),
      changeFrequency: 'yearly',
      priority: 0.4,
    },
    ...blogRoutes,
  ];
}

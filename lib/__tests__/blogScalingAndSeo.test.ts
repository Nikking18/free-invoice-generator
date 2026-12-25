import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { BLOG_POSTS, getBlogPosts, getLatestBlogDate } from '../blogs';
import sitemap from '../../app/sitemap';
import { GET as getPricingMd } from '../../app/pricing.md/route';
import { GET as getLlmsTxt } from '../../app/llms.txt/route';
import { metadata as homeMetadata } from '../../app/page';
import { BUYER_GUIDES } from '../buyerGuides';
import { COMPARISON_GUIDES } from '../comparisons';
import { TOOL_PRESETS } from '../toolPresets';

describe('Blog scaling, editorial queue & AI-SEO endpoints', () => {
  it('places newly appended blog posts at the top of /blog newest-first without disturbing legacy order', () => {
    const beforeOrdered = getBlogPosts('en');
    const previousTopId = beforeOrdered[0].id;
    const syntheticPost = {
      ...BLOG_POSTS[0],
      id: 'post-999-test',
      slug: 'synthetic-test-post',
      title: 'Synthetic New Post',
      date: 'January 1, 2099',
    };
    BLOG_POSTS.push(syntheticPost);
    try {
      const ordered = getBlogPosts('en');
      expect(ordered[0].id).toBe('post-999-test');
      expect(ordered[1].id).toBe(previousTopId);
      expect(ordered.findIndex((p) => p.id === 'post-1')).toBeLessThan(
        ordered.findIndex((p) => p.id === 'post-21')
      );
      expect(getLatestBlogDate().toISOString().startsWith('2099-01-01')).toBe(true);
    } finally {
      BLOG_POSTS.pop();
    }
  });

  it('dynamically sets /blog lastModified and includes /pricing.md in sitemap', () => {
    const entries = sitemap();
    const blogEntry = entries.find((e) => e.url === 'https://www.freeinvoice.live/blog');
    const pricingMdEntry = entries.find((e) => e.url === 'https://www.freeinvoice.live/pricing.md');

    expect(blogEntry).toBeDefined();
    expect(blogEntry?.lastModified).toEqual(getLatestBlogDate());
    expect(pricingMdEntry).toBeDefined();
  });

  it('serves machine-readable /pricing.md with accurate 0%-fee plan tiers and EARLY25 details', async () => {
    const res = getPricingMd();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/markdown');
    const body = await res.text();
    expect(body).toContain('Private Guest Mode');
    expect(body).toContain('Free Cloud Account');
    expect(body).toContain('$10/month');
    expect(body).toContain('$19.99/month');
    expect(body).toContain('EARLY25');
    expect(body).toContain('Dodo Payments');
    expect(body).not.toMatch(/Stripe/i);
  });

  it('exposes /pricing.md and /tools inside /llms.txt', async () => {
    const res = getLlmsTxt();
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('https://www.freeinvoice.live/pricing.md');
    expect(body).toContain('https://www.freeinvoice.live/tools');
  });

  it('exports explicit homepage metadata description to satisfy SEO audits', () => {
    expect(typeof homeMetadata.description).toBe('string');
    expect((homeMetadata.description ?? '').length).toBeGreaterThanOrEqual(80);
  });

  it('keeps queued blog clusters non-overlapping and published clusters present in BLOG_POSTS', () => {
    const queuePath = path.join(process.cwd(), 'docs', 'seo-blog-cluster-queue.json');
    const queue = JSON.parse(fs.readFileSync(queuePath, 'utf8')) as {
      clusters: { slug: string; category: string; status: 'queued' | 'published' }[];
    };
    const blogSlugSet = new Set(BLOG_POSTS.map((p) => p.slug));
    const nonBlogSlugs = new Set([
      ...BUYER_GUIDES.map((g) => g.slug),
      ...COMPARISON_GUIDES.map((g) => g.slug),
      ...TOOL_PRESETS.map((t) => t.slug),
    ]);
    const seenClusterSlugs = new Set<string>();
    const validCategories = new Set([
      'Invoicing 101',
      'Payment Terms',
      'Late Payments',
      'Privacy & Security',
    ]);

    expect(queue.clusters.length).toBeGreaterThanOrEqual(30);
    for (const c of queue.clusters) {
      expect(nonBlogSlugs.has(c.slug)).toBe(false);
      expect(seenClusterSlugs.has(c.slug)).toBe(false);
      expect(validCategories.has(c.category)).toBe(true);
      if (c.status === 'queued') {
        expect(blogSlugSet.has(c.slug)).toBe(false);
      } else if (c.status === 'published') {
        expect(blogSlugSet.has(c.slug)).toBe(true);
      }
      seenClusterSlugs.add(c.slug);
    }
  });
});

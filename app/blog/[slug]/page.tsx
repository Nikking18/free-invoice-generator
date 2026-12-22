import type { Metadata } from 'next';
import React from 'react';
import { notFound } from 'next/navigation';
import { BLOG_POSTS, getBlogPostBySlug } from '../../../lib/blogs';
import { BlogPostClient } from '../../../components/BlogPostClient';
import { safeJsonLd } from '../../../lib/safeJsonLd';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  return BLOG_POSTS.map((post) => ({
    slug: post.slug,
  }));
}

function toIsoDate(raw: string): string {
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? '2026-12-01T00:00:00.000Z' : parsed.toISOString();
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = getBlogPostBySlug(slug);

  if (!post) {
    return {
      title: 'Article Not Found - Free Invoice Generator',
    };
  }

  const publishedDate = toIsoDate(post.date);

  return {
    title: `${post.title} | Free Invoice`,
    description: post.summary,
    keywords: [
      post.category,
      'invoice guide',
      'freelance billing',
      'payment terms',
      'pdf invoice generator',
      'tax invoice best practices',
      post.title.toLowerCase(),
    ],
    authors: [{ name: 'Free Invoice Editorial Team', url: 'https://www.freeinvoice.live' }],
    openGraph: {
      title: `${post.title} | Free Invoice Guide`,
      description: post.summary,
      url: `https://www.freeinvoice.live/blog/${post.slug}`,
      siteName: 'Free Invoice',
      type: 'article',
      publishedTime: publishedDate,
      modifiedTime: publishedDate,
      authors: ['Free Invoice Editorial Team'],
      images: [
        {
          url: 'https://www.freeinvoice.live/opengraph-image',
          width: 1200,
          height: 630,
          alt: 'Free Invoice — Private No-Signup PDF Invoice Generator & Cloud Billing',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${post.title} | Free Invoice`,
      description: post.summary,
      images: ['https://www.freeinvoice.live/twitter-image'],
    },
    alternates: {
      canonical: `https://www.freeinvoice.live/blog/${post.slug}`,
    },
  };
}

export default async function BlogPostPage({ params }: PageProps) {
  const { slug } = await params;
  const post = getBlogPostBySlug(slug);

  if (!post) {
    notFound();
  }

  const publishedDate = toIsoDate(post.date);

  const blogPostingJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.summary,
    image: 'https://www.freeinvoice.live/opengraph-image',
    datePublished: publishedDate,
    dateModified: publishedDate,
    inLanguage: 'en-US',
    articleSection: post.category,
    author: {
      '@type': 'Organization',
      name: 'Free Invoice Editorial Team',
      url: 'https://www.freeinvoice.live',
    },
    publisher: {
      '@type': 'Organization',
      name: 'Free Invoice Generator',
      logo: {
        '@type': 'ImageObject',
        url: 'https://www.freeinvoice.live/favicon.png',
      },
    },
    'mainEntityOfPage': {
      '@type': 'WebPage',
      '@id': `https://www.freeinvoice.live/blog/${post.slug}`,
    },
  };

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: 'https://www.freeinvoice.live',
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Blog & Invoicing Guides',
        item: 'https://www.freeinvoice.live/blog',
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: post.title,
        item: `https://www.freeinvoice.live/blog/${post.slug}`,
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(blogPostingJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }}
      />
      <BlogPostClient slug={slug} />
    </>
  );
}

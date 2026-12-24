import { redirect } from 'next/navigation';
import { HOME_FAQS } from '../components/HomeSeoOverview';
import { LandingPage } from '../components/LandingPage';
import { safeJsonLd } from '../lib/safeJsonLd';

const WORKSPACE_QUERY_KEYS = ['tour', 'edit', 'tab', 'email_verify', 'invoice'] as const;

interface HomePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const resolved = await searchParams;
  const hasWorkspaceParam = WORKSPACE_QUERY_KEYS.some((key) => {
    const val = resolved[key];
    if (Array.isArray(val)) return val.some((item) => item.trim().length > 0);
    return typeof val === 'string' && val.trim().length > 0;
  });

  if (hasWorkspaceParam) {
    const qs = new URLSearchParams();
    for (const [key, val] of Object.entries(resolved)) {
      if (Array.isArray(val)) {
        for (const item of val) {
          qs.append(key, item);
        }
      } else if (typeof val === 'string') {
        qs.set(key, val);
      }
    }
    const queryString = qs.toString();
    redirect(queryString ? `/builder?${queryString}` : '/builder');
  }

  const homeFaqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: HOME_FAQS.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(homeFaqJsonLd) }}
      />
      <LandingPage />
    </>
  );
}

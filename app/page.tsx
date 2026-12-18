import { HomeWorkspaceClient } from '../components/HomeWorkspaceClient';
import { HOME_FAQS, HomeSeoOverview } from '../components/HomeSeoOverview';

export default function HomePage() {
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
        dangerouslySetInnerHTML={{ __html: JSON.stringify(homeFaqJsonLd) }}
      />
      <HomeWorkspaceClient seoOverview={<HomeSeoOverview />} />
    </>
  );
}

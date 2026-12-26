'use client';

import { useState } from 'react';
import { MarketingHeader } from './MarketingHeader';
import { BlogSection } from './BlogSection';
import { FeedbackWidget } from './FeedbackWidget';
import { PrivacyModal } from './PrivacyBanner';
import { SiteFooter } from './SiteFooter';

export function BlogPageClient() {
  const [showPrivacyModal, setShowPrivacyModal] = useState<boolean>(false);

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F8F5] text-[#0D1912] font-sans antialiased">
      <MarketingHeader active="blog" />

      <main id="main-content" className="flex-1">
        <BlogSection />
      </main>

      <SiteFooter onShowPrivacy={() => setShowPrivacyModal(true)} />

      <PrivacyModal isOpen={showPrivacyModal} onClose={() => setShowPrivacyModal(false)} />

      <FeedbackWidget />
    </div>
  );
}

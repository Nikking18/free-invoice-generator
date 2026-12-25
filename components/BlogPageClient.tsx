'use client';

import { useState } from 'react';
import { BlogHeader } from './BlogHeader';
import { BlogSection } from './BlogSection';
import { FeedbackWidget } from './FeedbackWidget';
import { PrivacyModal } from './PrivacyBanner';
import { SiteFooter } from './SiteFooter';

export function BlogPageClient() {
  const [showPrivacyModal, setShowPrivacyModal] = useState<boolean>(false);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-slate-900 font-sans antialiased">
      <BlogHeader backLink="/builder" backTextKey="btnBackToApp" defaultBackText="Back to Builder" />

      <main id="main-content" className="flex-1">
        <BlogSection />
      </main>

      <SiteFooter onShowPrivacy={() => setShowPrivacyModal(true)} />

      <PrivacyModal isOpen={showPrivacyModal} onClose={() => setShowPrivacyModal(false)} />

      <FeedbackWidget />
    </div>
  );
}

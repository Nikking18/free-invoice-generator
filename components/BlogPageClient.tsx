'use client';

import React, { useState } from 'react';
import { BlogHeader } from './BlogHeader';
import { BlogSection } from './BlogSection';
import { FeedbackWidget } from './FeedbackWidget';
import { PrivacyModal } from './PrivacyBanner';
import { SiteFooter } from './SiteFooter';

export function BlogPageClient() {
  const [showPrivacyModal, setShowPrivacyModal] = useState<boolean>(false);

  return (
    <div className="min-h-screen flex flex-col bg-white text-black font-sans antialiased">
      {/* Blog Navigation Header */}
      <BlogHeader backLink="/" backTextKey="btnBackToApp" defaultBackText="Back to App" />

      {/* Main Blog & News Section */}
      <main className="flex-1 bg-white">
        <BlogSection />
      </main>

      <SiteFooter onShowPrivacy={() => setShowPrivacyModal(true)} />

      {/* Privacy Notice Modal */}
      <PrivacyModal isOpen={showPrivacyModal} onClose={() => setShowPrivacyModal(false)} />

      <FeedbackWidget />
    </div>
  );
}

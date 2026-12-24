import type { Metadata } from 'next';
import { ArDashboardPanel } from '../../components/ArDashboardPanel';
import { BlogHeader } from '../../components/BlogHeader';
import { SiteFooter } from '../../components/SiteFooter';

export const metadata: Metadata = {
  title: 'AR Dashboard | Free Invoice Generator',
  description: 'Track accounts receivable aging by currency and manage recurring invoice schedules.',
  robots: { index: false, follow: false },
};

export default function DashboardPage() {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <BlogHeader backLink="/builder" defaultBackText="Invoice Builder" />
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <ArDashboardPanel />
      </main>
      <SiteFooter />
    </div>
  );
}

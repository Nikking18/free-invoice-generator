import type { Metadata } from 'next';
import { ArDashboardPanel } from '../../components/ArDashboardPanel';
import { SiteFooter } from '../../components/SiteFooter';
import { VoltAppNav } from '../../components/VoltAppNav';

export const metadata: Metadata = {
  title: 'Money-in-Flight Pipeline | Free Invoice Generator',
  description: 'Track accounts receivable aging by currency, cash velocity, and recurring invoice schedules.',
  robots: { index: false, follow: false },
};

export default function DashboardPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#F5F8F5] text-[#0D1912]">
      <VoltAppNav active="dashboard" newInvoiceHref="/builder" />
      <main id="main-content" className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <ArDashboardPanel />
      </main>
      <SiteFooter />
    </div>
  );
}

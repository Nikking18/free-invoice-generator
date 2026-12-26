'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Menu, Plus, X } from 'lucide-react';
import { BrandMark } from './BrandMark';

export type VoltAppNavSection =
  | 'dashboard'
  | 'builder'
  | 'saved'
  | 'clients'
  | 'billing'
  | 'team'
  | 'admin';

export interface VoltAppNavProps {
  active: VoltAppNavSection;
  newInvoiceHref?: string;
}

const APP_LINKS: { key: VoltAppNavSection; href: string; label: string }[] = [
  { key: 'dashboard', href: '/dashboard', label: 'Pipeline' },
  { key: 'builder', href: '/builder', label: 'Builder' },
  { key: 'saved', href: '/builder?tab=saved', label: 'Saved' },
  { key: 'clients', href: '/builder?tab=clients', label: 'Clients' },
  { key: 'billing', href: '/settings/billing', label: 'Billing' },
  { key: 'team', href: '/settings/team', label: 'Team' },
];

export function VoltAppNav({ active, newInvoiceHref = '/builder' }: VoltAppNavProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="no-print sticky top-0 z-30 bg-[#112A1F] border-b border-[rgba(203,224,210,0.14)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-3">
        <div className="flex items-center gap-6 lg:gap-8 min-w-0 h-full">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-white hover:opacity-90 transition-opacity shrink-0 focus-visible:outline-[#9FE870]"
          >
            <BrandMark variant="dark" size={26} />
            <span className="font-display text-[17px] font-bold tracking-[-0.03em] leading-none truncate">
              Free Invoice
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-1 h-full" aria-label="Workspace navigation">
            {APP_LINKS.map((item) => {
              const isActive = item.key === active;
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative h-full px-3.5 inline-flex items-center text-[13.5px] transition-colors whitespace-nowrap focus-visible:outline-[#9FE870] ${
                    isActive
                      ? 'text-[#9FE870] font-bold'
                      : 'text-[#CBE0D2] font-medium hover:text-white'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-2.5 right-2.5 bottom-0 h-[3px] rounded-t-[3px] bg-[#9FE870]"
                    />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            href={newInvoiceHref}
            className="inline-flex items-center justify-center gap-1.5 h-9 min-h-[44px] sm:min-h-[36px] px-4 rounded-full bg-[#9FE870] hover:bg-[#B1F087] text-[#0B1F16] text-[13px] font-bold tracking-[-0.01em] transition-colors whitespace-nowrap focus-visible:outline-[#9FE870]"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
            <span>New Invoice</span>
          </Link>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? 'Close workspace menu' : 'Open workspace menu'}
            aria-expanded={menuOpen}
            className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg text-[#CBE0D2] hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-[#9FE870]"
          >
            {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav
          aria-label="Mobile workspace navigation"
          className="md:hidden border-t border-[rgba(203,224,210,0.14)] bg-[#0B1F16] px-4 py-2.5 space-y-1"
        >
          {APP_LINKS.map((item) => {
            const isActive = item.key === active;
            return (
              <Link
                key={item.key}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className={`flex items-center min-h-[44px] px-3 rounded-lg text-sm transition-colors ${
                  isActive
                    ? 'bg-[rgba(159,232,112,0.14)] text-[#9FE870] font-bold'
                    : 'text-[#CBE0D2] font-medium hover:text-white hover:bg-white/5'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      )}
    </header>
  );
}

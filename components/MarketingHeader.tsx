'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import { BrandMark } from './BrandMark';

export interface MarketingHeaderProps {
  active?: 'home' | 'pricing' | 'tools' | 'compare' | 'blog';
}

const NAV_LINKS = [
  { key: 'home', href: '/#how-it-works', label: 'How it works' },
  { key: 'tools', href: '/tools', label: 'Free Tools' },
  { key: 'compare', href: '/compare', label: 'Compare' },
  { key: 'pricing', href: '/pricing', label: 'Pricing' },
  { key: 'blog', href: '/blog', label: 'Blog' },
] as const;

export function MarketingHeader({ active }: MarketingHeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="no-print sticky top-0 z-30 bg-[#112A1F]/95 backdrop-blur-xs border-b border-[rgba(203,224,210,0.14)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 text-white hover:opacity-90 transition-opacity shrink-0 focus-visible:outline-[#9FE870]"
        >
          <BrandMark variant="dark" size={28} />
          <span className="font-display text-lg font-bold tracking-[-0.03em] leading-none">
            Free Invoice
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-1" aria-label="Primary">
          {NAV_LINKS.map((item) => {
            const isActive = active && active !== 'home' && item.key === active;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? 'page' : undefined}
                className={`px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-[#9FE870] ${
                  isActive
                    ? 'text-[#9FE870] bg-[rgba(159,232,112,0.1)]'
                    : 'text-[#CBE0D2] hover:text-white'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <Link
            href="/login"
            className="hidden sm:inline-flex items-center px-3 py-2 text-sm font-semibold text-white hover:text-[#9FE870] transition-colors whitespace-nowrap focus-visible:outline-[#9FE870]"
          >
            Sign in
          </Link>
          <Link
            href="/builder"
            className="inline-flex items-center justify-center px-4 sm:px-5 h-9 min-h-[44px] sm:min-h-[36px] rounded-full bg-[#9FE870] hover:bg-[#B1F087] text-[#0B1F16] text-sm font-bold tracking-[-0.01em] transition-colors whitespace-nowrap focus-visible:outline-[#9FE870]"
          >
            Start free
          </Link>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
            className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg text-[#CBE0D2] hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-[#9FE870]"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-[rgba(203,224,210,0.14)] bg-[#0B1F16] px-4 py-3 space-y-1"
        >
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center min-h-[44px] px-3 rounded-lg text-sm font-medium text-[#CBE0D2] hover:text-[#9FE870] hover:bg-white/5 transition-colors"
            >
              {item.label}
            </Link>
          ))}
          <Link
            href="/login"
            onClick={() => setMobileMenuOpen(false)}
            className="flex items-center min-h-[44px] px-3 rounded-lg text-sm font-semibold text-white hover:text-[#9FE870] hover:bg-white/5 transition-colors"
          >
            Sign in
          </Link>
        </nav>
      )}
    </header>
  );
}

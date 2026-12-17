import type { PdfTemplateStyle } from './types';

/**
 * Plan rules — the ONLY place tier limits live.
 * The server PDF route, the UI, and (later) billing all read from here.
 */
export type Plan = 'guest' | 'free' | 'pro' | 'business';

export interface PdfLimit {
  count: number;
  per: 'day' | 'month';
}

export interface Entitlement {
  /** null = unlimited */
  pdfLimit: PdfLimit | null;
  watermark: boolean;
  /** Whether the custom logo may appear on exported PDFs (preview is always allowed). */
  logoOnExport: boolean;
  templates: readonly PdfTemplateStyle[];
  cloud: false | 'limited' | true;
  email: boolean;
  whatsapp: boolean;
  seatsIncluded: number;
}

export const BASIC_TEMPLATES: readonly PdfTemplateStyle[] = ['classic', 'minimal', 'compact'];
export const PRO_TEMPLATES: readonly PdfTemplateStyle[] = ['modern', 'bold'];
const ALL_TEMPLATES: readonly PdfTemplateStyle[] = [...BASIC_TEMPLATES, ...PRO_TEMPLATES];

export const ENTITLEMENTS: Record<Plan, Entitlement> = {
  guest: {
    pdfLimit: { count: 2, per: 'day' },
    watermark: true,
    logoOnExport: false,
    templates: BASIC_TEMPLATES,
    cloud: false,
    email: false,
    whatsapp: false,
    seatsIncluded: 1,
  },
  free: {
    pdfLimit: { count: 10, per: 'month' },
    watermark: false,
    logoOnExport: false,
    templates: BASIC_TEMPLATES,
    cloud: 'limited',
    email: false,
    whatsapp: false,
    seatsIncluded: 1,
  },
  pro: {
    pdfLimit: null,
    watermark: false,
    logoOnExport: true,
    templates: ALL_TEMPLATES,
    cloud: true,
    email: true,
    whatsapp: true,
    seatsIncluded: 1,
  },
  business: {
    pdfLimit: null,
    watermark: false,
    logoOnExport: true,
    templates: ALL_TEMPLATES,
    cloud: true,
    email: true,
    whatsapp: true,
    seatsIncluded: 3,
  },
};

export function getEntitlements(plan: Plan): Entitlement {
  return ENTITLEMENTS[plan];
}

export function isTemplateAllowed(plan: Plan, style: PdfTemplateStyle | undefined): boolean {
  if (!style) return true;
  return ENTITLEMENTS[plan].templates.includes(style);
}

/** Pick the template that will actually be rendered for a plan (falls back to Classic). */
export function resolveTemplate(plan: Plan, style: PdfTemplateStyle | undefined): PdfTemplateStyle {
  return style && isTemplateAllowed(plan, style) ? style : 'classic';
}

export function isProTemplate(style: PdfTemplateStyle): boolean {
  return PRO_TEMPLATES.includes(style);
}

import { Document, Image, Link as PdfLink, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import type { BusinessProfile, Invoice, PdfTemplateStyle } from '../types';
import type { InvoiceCalculations } from '../calculations';
import {
  calculateLineItemTotal,
  formatCurrency,
  formatDate,
  getDocumentLabels,
  getReverseChargeNotice,
  getSecondaryTaxLabel,
  getSmallBusinessNotice,
} from '../calculations';
import { INVOICE_LABELS } from '../i18n/translations';
import { formatSafeDateTime } from '../invoiceDefaults';
import { getSanitizedClientName, formatUnitLabel } from '../utils';
import { Watermark } from './Watermark';

interface Theme {
  headingFont: 'NotoSans' | 'NotoSerif';
  topAccentBar: boolean; // 4px accent bar at top of page (Modern)
  headerBand: boolean; // full-width dark header banner (Bold)
  darkSummary: boolean; // dark slate summary card & table header (Bold)
  titleWeight: 400 | 700;
  boxed: boolean; // structured info cards & bordered table (Classic, Compact)
  accent: string;
  muted: string;
  threeBoxes: boolean; // From / Bill To / Details (Compact)
  pagePadding: number;
}

const THEMES: Record<PdfTemplateStyle, Theme> = {
  classic: {
    headingFont: 'NotoSerif',
    topAccentBar: false,
    headerBand: false,
    darkSummary: false,
    titleWeight: 700,
    boxed: true,
    accent: '#0F172A',
    muted: '#64748B',
    threeBoxes: false,
    pagePadding: 38,
  },
  minimal: {
    headingFont: 'NotoSans',
    topAccentBar: false,
    headerBand: false,
    darkSummary: false,
    titleWeight: 400,
    boxed: false,
    accent: '#0F172A',
    muted: '#94A3B8',
    threeBoxes: false,
    pagePadding: 42,
  },
  compact: {
    headingFont: 'NotoSans',
    topAccentBar: false,
    headerBand: false,
    darkSummary: false,
    titleWeight: 700,
    boxed: true,
    accent: '#0F172A',
    muted: '#64748B',
    threeBoxes: true,
    pagePadding: 28,
  },
  modern: {
    headingFont: 'NotoSans',
    topAccentBar: true,
    headerBand: false,
    darkSummary: false,
    titleWeight: 700,
    boxed: false,
    accent: '#047857',
    muted: '#64748B',
    threeBoxes: false,
    pagePadding: 38,
  },
  bold: {
    headingFont: 'NotoSans',
    topAccentBar: false,
    headerBand: true,
    darkSummary: true,
    titleWeight: 700,
    boxed: false,
    accent: '#0F172A',
    muted: '#64748B',
    threeBoxes: false,
    pagePadding: 36,
  },
};

export interface InvoiceDocumentProps {
  invoice: Invoice;
  profile: BusinessProfile;
  totals: InvoiceCalculations;
  templateStyle: PdfTemplateStyle;
  currency: { code: string; symbol: string };
  watermark: boolean;
  showLogo: boolean;
}

/** react-pdf can only embed PNG and JPEG images. */
function isEmbeddableImage(src?: string): src is string {
  return !!src && /^data:image\/(png|jpe?g);base64,/i.test(src);
}

export function InvoiceDocument({
  invoice,
  profile,
  totals,
  templateStyle,
  currency,
  watermark,
  showLogo,
}: InvoiceDocumentProps) {
  const baseTheme = THEMES[templateStyle] ?? THEMES.classic;
  const customAccent =
    showLogo && profile.brandAccentColor && /^#[0-9a-fA-F]{6}$/.test(profile.brandAccentColor)
      ? profile.brandAccentColor
      : null;
  const theme: Theme = customAccent ? { ...baseTheme, accent: customAccent } : baseTheme;
  const invoiceLang = invoice.invoiceLanguage || profile.defaultInvoiceLanguage || 'en';
  const labels = INVOICE_LABELS[invoiceLang] || INVOICE_LABELS.en;
  const docLabels = getDocumentLabels(invoice.documentType, invoiceLang, labels);
  const secondaryTaxTotal = totals.secondaryTaxTotal ?? 0;
  const withholdingTaxTotal = totals.withholdingTaxTotal ?? 0;
  const netPayable = totals.netPayable ?? totals.grandTotal;
  const money = (n: number) => formatCurrency(n, currency.code, currency.symbol);
  const clientName = getSanitizedClientName(invoice.clientName);
  const logo = showLogo && isEmbeddableImage(profile.logoBase64) ? profile.logoBase64 : null;
  const paid = Math.max(0, netPayable - totals.balanceDue);
  const safePayLink = (() => {
    const raw = (invoice.paymentLink || '').trim();
    if (!raw) return null;
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'upi:' ? raw : null;
    } catch {
      return null;
    }
  })();

  const isClassic = templateStyle === 'classic';
  const isModern = templateStyle === 'modern';
  const fullBleedTop = theme.headerBand || theme.topAccentBar;

  const s = StyleSheet.create({
    page: {
      fontFamily: 'NotoSans',
      fontSize: 9,
      color: '#0F172A',
      paddingTop: fullBleedTop ? 0 : theme.pagePadding,
      paddingBottom: theme.pagePadding + 20,
      paddingHorizontal: fullBleedTop ? 0 : theme.pagePadding,
    },
    frame: { flexGrow: 1 },
    accentBar: {
      height: 5,
      backgroundColor: theme.accent,
      width: '100%',
    },
    headerWrap: theme.topAccentBar
      ? { paddingHorizontal: theme.pagePadding, paddingTop: theme.pagePadding - 6 }
      : {},
    body: fullBleedTop ? { paddingHorizontal: theme.pagePadding, paddingTop: 18 } : {},
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      paddingBottom: 14,
      marginBottom: theme.headerBand ? 0 : 14,
      borderBottomWidth: theme.headerBand ? 0 : isClassic ? 2 : 1,
      borderBottomColor: isClassic ? '#0F172A' : '#E2E8F0',
      ...(theme.headerBand
        ? { backgroundColor: theme.accent, color: '#ffffff', padding: theme.pagePadding }
        : {}),
    },
    bizName: {
      fontFamily: theme.headingFont,
      fontSize: isClassic ? 16 : 13,
      fontWeight: 700,
      color: theme.headerBand ? '#ffffff' : '#0F172A',
    },
    small: {
      fontSize: 8.5,
      lineHeight: 1.45,
      color: theme.headerBand ? '#CBD5E1' : '#475569',
    },
    title: {
      fontFamily: theme.headingFont,
      fontSize: templateStyle === 'minimal' ? 20 : 24,
      fontWeight: theme.titleWeight,
      letterSpacing: templateStyle === 'minimal' ? 3 : 1.2,
      textAlign: 'right',
      color: theme.headerBand ? '#ffffff' : isModern ? theme.accent : '#0F172A',
    },
    invNo: {
      fontSize: 10,
      fontWeight: 700,
      textAlign: 'right',
      marginTop: 3,
      color: theme.headerBand ? '#E2E8F0' : '#334155',
    },
    status: {
      marginTop: 6,
      alignSelf: 'flex-end',
      fontSize: 7.5,
      fontWeight: 700,
      textTransform: 'uppercase',
      paddingVertical: 2.5,
      paddingHorizontal: 8,
      borderRadius: isModern || theme.headerBand ? 10 : 3,
      borderWidth: theme.headerBand ? 0 : 1,
      borderColor: '#CBD5E1',
      backgroundColor: theme.headerBand ? '#34D399' : '#F8FAFC',
      color: theme.headerBand ? '#0F172A' : '#334155',
    },
    infoRow: { flexDirection: 'row', marginBottom: 14 },
    box: {
      flex: 1,
      padding: theme.boxed ? 9 : theme.headerBand ? 10 : 0,
      borderWidth: theme.boxed ? 1 : 0,
      borderColor: '#E2E8F0',
      borderRadius: theme.boxed ? 4 : 0,
      backgroundColor: theme.boxed || theme.headerBand ? '#F8FAFC' : undefined,
      ...(theme.headerBand ? { borderLeftWidth: 3, borderLeftColor: theme.accent } : {}),
    },
    boxLabel: {
      fontSize: 7,
      fontWeight: 700,
      color: theme.muted,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      marginBottom: 4,
    },
    clientName: { fontSize: 10.5, fontWeight: 700, color: '#0F172A', marginBottom: 2 },
    metaRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 2.5,
      borderBottomWidth: 0.5,
      borderBottomColor: '#E2E8F0',
    },
    metaLabel: { fontSize: 7.5, fontWeight: 700, color: theme.muted, textTransform: 'uppercase' },
    metaValue: { fontSize: 8.5, fontWeight: 700, textAlign: 'right', maxWidth: '60%', color: '#0F172A' },
    table: {
      borderWidth: theme.boxed ? 1 : 0,
      borderColor: '#E2E8F0',
      borderRadius: theme.boxed ? 4 : 0,
      marginBottom: 14,
    },
    th: {
      flexDirection: 'row',
      backgroundColor: theme.darkSummary
        ? theme.accent
        : theme.boxed
          ? '#F1F5F9'
          : undefined,
      borderBottomWidth: theme.darkSummary ? 0 : isModern ? 1.5 : 1,
      borderTopWidth: isClassic ? 1 : 0,
      borderTopColor: '#0F172A',
      borderBottomColor: isModern ? theme.accent : theme.boxed ? '#CBD5E1' : '#0F172A',
    },
    thCell: {
      fontSize: 7.5,
      fontWeight: 700,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      paddingVertical: 6.5,
      paddingHorizontal: 6,
      color: theme.darkSummary ? '#ffffff' : '#334155',
    },
    tr: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: '#E2E8F0' },
    td: { paddingVertical: 6.5, paddingHorizontal: 6, fontSize: 8.5, color: '#0F172A' },
    colDesc: { flex: 5 },
    colQty: { flex: 1.6, textAlign: 'center' },
    colPrice: { flex: 2, textAlign: 'right' },
    colAmt: { flex: 2, textAlign: 'right' },
    discountNote: { fontSize: 7.5, color: '#047857', marginTop: 1 },
    bottom: { flexDirection: 'row', gap: 16, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#E2E8F0' },
    notes: { flex: 7 },
    noteBlock: {
      marginBottom: 8,
      padding: theme.boxed ? 7 : 0,
      borderWidth: theme.boxed ? 0.75 : 0,
      borderColor: '#E2E8F0',
      borderRadius: theme.boxed ? 4 : 0,
      ...(theme.headerBand ? { borderLeftWidth: 3, borderLeftColor: theme.accent, paddingLeft: 8 } : {}),
    },
    noteText: { fontSize: 8.5, lineHeight: 1.45, color: '#475569' },
    totals: {
      flex: 5,
      padding: theme.boxed || isModern || theme.darkSummary ? 10 : 4,
      borderWidth: theme.boxed || isModern ? 1 : 0,
      borderColor: '#CBD5E1',
      borderRadius: 6,
      backgroundColor: theme.darkSummary
        ? theme.accent
        : theme.boxed || isModern
          ? '#F8FAFC'
          : undefined,
      ...(isModern ? { borderTopWidth: 2.5, borderTopColor: theme.accent } : {}),
    },
    totRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2.5 },
    totLabel: { fontSize: 8.5, color: theme.darkSummary ? '#CBD5E1' : '#475569' },
    totValue: { fontSize: 8.5, color: theme.darkSummary ? '#ffffff' : '#0F172A' },
    grand: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingTop: 6,
      marginTop: 5,
      borderTopWidth: 1.25,
      borderTopColor: theme.darkSummary ? '#475569' : '#0F172A',
    },
    grandText: {
      fontSize: 11,
      fontWeight: 700,
      color: theme.darkSummary ? '#ffffff' : '#0F172A',
    },
    grandAmount: {
      fontSize: 11,
      fontWeight: 700,
      color: theme.darkSummary ? '#6EE7B7' : isModern ? theme.accent : '#0F172A',
    },
    signatureBlock: {
      marginTop: 14,
      padding: 10,
      borderWidth: 1,
      borderColor: '#A7F3D0',
      borderRadius: 4,
      backgroundColor: '#ECFDF5',
    },
    signatureLabel: {
      fontSize: 7.5,
      fontWeight: 700,
      textTransform: 'uppercase',
      letterSpacing: 0.7,
      color: '#047857',
      marginBottom: 4,
    },
    signatureTyped: {
      fontFamily: 'NotoSerif',
      fontSize: 13,
      fontWeight: 400,
      color: '#0F172A',
      marginTop: 4,
      marginBottom: 4,
    },
    signatureMeta: {
      fontSize: 8,
      color: '#334155',
      lineHeight: 1.4,
    },
  });

  const metaRows: Array<[string, string]> = [[labels.dateIssued, formatDate(invoice.date)]];
  if (invoice.documentType !== 'receipt' || invoice.dueDate) {
    metaRows.push([docLabels.dateDue, formatDate(invoice.dueDate)]);
  }
  if (invoice.serviceDate) metaRows.push([docLabels.serviceDate, formatDate(invoice.serviceDate)]);
  if (invoice.paymentTerms) metaRows.push([labels.terms, invoice.paymentTerms]);
  if (invoice.projectTitle) metaRows.push([labels.project, invoice.projectTitle]);
  if (invoice.poNumber) metaRows.push([labels.poNumber, invoice.poNumber]);

  const BusinessBlock = (
    <View style={{ maxWidth: '58%' }}>
      {logo ? (
        // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt prop
        <Image src={logo} style={{ maxHeight: 46, maxWidth: 180, objectFit: 'contain', marginBottom: 6 }} />
      ) : (
        <Text style={s.bizName}>{profile.name || 'Your Business Name'}</Text>
      )}
      <View style={{ marginTop: 3 }}>
        {logo && profile.name ? (
          <Text style={[s.small, { fontWeight: 700, color: theme.headerBand ? '#ffffff' : '#0F172A' }]}>
            {profile.name}
          </Text>
        ) : null}
        {profile.ownerName ? <Text style={s.small}>Attn: {profile.ownerName}</Text> : null}
        {profile.address ? <Text style={s.small}>{profile.address}</Text> : null}
        {profile.email ? <Text style={s.small}>{profile.email}</Text> : null}
        {profile.phone ? <Text style={s.small}>{profile.phone}</Text> : null}
        {profile.website ? <Text style={s.small}>{profile.website}</Text> : null}
        {profile.taxId ? <Text style={s.small}>Tax ID / VAT / GST/HST: {profile.taxId}</Text> : null}
      </View>
    </View>
  );

  const ClientBlock = (
    <View style={s.box}>
      <Text style={s.boxLabel}>{labels.billTo}</Text>
      {clientName ? <Text style={s.clientName}>{clientName}</Text> : <Text style={s.noteText}>{labels.noClient}</Text>}
      {invoice.clientCompany ? (
        <Text style={[s.small, { fontWeight: 700, color: '#1E293B' }]}>{invoice.clientCompany}</Text>
      ) : null}
      {invoice.clientAddress ? <Text style={s.small}>{invoice.clientAddress}</Text> : null}
      {invoice.clientEmail ? <Text style={s.small}>{invoice.clientEmail}</Text> : null}
      {invoice.clientPhone ? <Text style={s.small}>{invoice.clientPhone}</Text> : null}
      {invoice.clientTaxId ? (
        <Text style={s.small}>
          {labels.clientTaxId}: {invoice.clientTaxId}
        </Text>
      ) : null}
    </View>
  );

  const MetaBlock = (
    <View style={s.box}>
      {theme.threeBoxes ? <Text style={s.boxLabel}>Details</Text> : null}
      {metaRows.map(([label, value]) => (
        <View key={label} style={s.metaRow}>
          <Text style={s.metaLabel}>{label}</Text>
          <Text style={s.metaValue}>{value}</Text>
        </View>
      ))}
    </View>
  );

  return (
    <Document
      title={`${docLabels.title} ${invoice.invoiceNumber}`}
      author={profile.name || 'freeinvoice.live'}
      creator="freeinvoice.live"
      producer="freeinvoice.live"
    >
      <Page size="A4" style={s.page}>
        <View style={s.frame}>
          {theme.topAccentBar ? <View style={s.accentBar} /> : null}

          {/* Header */}
          <View style={s.headerWrap}>
            <View style={s.header}>
              {BusinessBlock}
              <View>
                <Text style={s.title}>{docLabels.title}</Text>
                <Text style={s.invNo}>#{invoice.invoiceNumber || 'INV-0000'}</Text>
                <Text style={s.status}>{invoice.status}</Text>
              </View>
            </View>
          </View>

          <View style={s.body}>
            {/* Client & dates */}
            <View style={[s.infoRow, { gap: 12 }]} wrap={false}>
              {theme.threeBoxes ? (
                <View style={s.box}>
                  <Text style={s.boxLabel}>From</Text>
                  <Text style={s.clientName}>{profile.name || 'Seller'}</Text>
                  {profile.address ? <Text style={s.small}>{profile.address}</Text> : null}
                  {profile.phone ? <Text style={s.small}>{profile.phone}</Text> : null}
                </View>
              ) : null}
              {ClientBlock}
              {MetaBlock}
            </View>

            {/* Line items */}
            <View style={s.table}>
              <View style={s.th} fixed>
                <Text style={[s.thCell, s.colDesc]}>{labels.description}</Text>
                <Text style={[s.thCell, s.colQty]}>{labels.qty}</Text>
                <Text style={[s.thCell, s.colPrice]}>{labels.price}</Text>
                <Text style={[s.thCell, s.colAmt]}>{labels.amount}</Text>
              </View>
              {invoice.lineItems.length === 0 ? (
                <View style={s.tr}>
                  <Text style={[s.td, { flex: 1, textAlign: 'center', color: '#94A3B8' }]}>
                    {labels.noItems}
                  </Text>
                </View>
              ) : (
                invoice.lineItems.map((item, idx) => (
                  <View key={item.id || idx} style={s.tr} wrap={false}>
                    <View style={[s.td, s.colDesc]}>
                      <Text style={{ fontWeight: 700 }}>{item.description || 'Item'}</Text>
                      {item.discount > 0 ? (
                        <Text style={s.discountNote}>
                          {labels.discount}: -{money(item.discount)}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={[s.td, s.colQty]}>
                      {item.quantity} {formatUnitLabel(item.quantity, item.unitType)}
                    </Text>
                    <Text style={[s.td, s.colPrice]}>{money(item.unitPrice)}</Text>
                    <Text style={[s.td, s.colAmt, { fontWeight: 700 }]}>
                      {money(calculateLineItemTotal(item, currency.code))}
                    </Text>
                  </View>
                ))
              )}
            </View>

            {/* Notes & totals */}
            <View style={s.bottom} wrap={false}>
              <View style={s.notes}>
                {invoice.reverseCharge ? (
                  <View style={s.noteBlock}>
                    <Text style={s.boxLabel}>VAT / TAX NOTICE</Text>
                    <Text style={[s.noteText, { fontWeight: 700, color: '#0F172A' }]}>
                      {getReverseChargeNotice(invoiceLang)}
                    </Text>
                  </View>
                ) : invoice.smallBusinessExempt ? (
                  <View style={s.noteBlock}>
                    <Text style={s.boxLabel}>VAT / TAX NOTICE</Text>
                    <Text style={[s.noteText, { fontWeight: 700, color: '#0F172A' }]}>
                      {getSmallBusinessNotice(invoiceLang)}
                    </Text>
                  </View>
                ) : null}
                {invoice.notes ? (
                  <View style={s.noteBlock}>
                    <Text style={s.boxLabel}>{labels.notes}</Text>
                    <Text style={s.noteText}>{invoice.notes}</Text>
                  </View>
                ) : null}
                {invoice.paymentInstructions ? (
                  <View style={s.noteBlock}>
                    <Text style={s.boxLabel}>{labels.paymentInstructions}</Text>
                    <Text style={s.noteText}>{invoice.paymentInstructions}</Text>
                  </View>
                ) : null}
                {safePayLink ? (
                  <View style={s.noteBlock}>
                    <Text style={[s.boxLabel, { color: '#047857' }]}>PAY ONLINE</Text>
                    <PdfLink
                      src={safePayLink}
                      style={{
                        fontSize: 8.5,
                        color: theme.darkSummary ? '#047857' : theme.accent,
                        textDecoration: 'underline',
                      }}
                    >
                      {safePayLink}
                    </PdfLink>
                  </View>
                ) : null}
                {invoice.terms ? (
                  <View style={s.noteBlock}>
                    <Text style={s.boxLabel}>{labels.termsConditions}</Text>
                    <Text style={s.noteText}>{invoice.terms}</Text>
                  </View>
                ) : null}
              </View>

              <View style={s.totals}>
                <View style={s.totRow}>
                  <Text style={s.totLabel}>{labels.subtotal}</Text>
                  <Text style={s.totValue}>{money(totals.subtotal)}</Text>
                </View>
                {totals.discountTotal > 0 ? (
                  <View style={s.totRow}>
                    <Text style={[s.totLabel, { color: theme.darkSummary ? '#6EE7B7' : '#047857' }]}>
                      {labels.discount}
                    </Text>
                    <Text style={[s.totValue, { color: theme.darkSummary ? '#6EE7B7' : '#047857' }]}>
                      -{money(totals.discountTotal)}
                    </Text>
                  </View>
                ) : null}
                {invoice.reverseCharge ? (
                  <View style={s.totRow}>
                    <Text style={s.totLabel}>Reverse charge</Text>
                    <Text style={s.totValue}>0%</Text>
                  </View>
                ) : invoice.smallBusinessExempt ? (
                  <View style={s.totRow}>
                    <Text style={s.totLabel}>{invoiceLang === 'de' ? '§19 UStG' : 'VAT exempt'}</Text>
                    <Text style={s.totValue}>0%</Text>
                  </View>
                ) : (
                  <>
                    {invoice.taxRate > 0 ? (
                      <View style={s.totRow}>
                        <Text style={s.totLabel}>
                          {labels.tax} ({invoice.taxRate}%)
                          {invoice.taxMode === 'inclusive' ? ' (Tax Included)' : ''}
                        </Text>
                        <Text style={s.totValue}>{money(totals.taxTotal)}</Text>
                      </View>
                    ) : null}
                    {(invoice.secondaryTaxRate ?? 0) > 0 ? (
                      <View style={s.totRow}>
                        <Text style={s.totLabel}>
                          {getSecondaryTaxLabel(invoice.secondaryTaxLabel)} ({invoice.secondaryTaxRate}%)
                          {invoice.taxMode === 'inclusive' ? ' (Tax Included)' : ''}
                        </Text>
                        <Text style={s.totValue}>{money(secondaryTaxTotal)}</Text>
                      </View>
                    ) : null}
                  </>
                )}
                {invoice.shippingFee > 0 ? (
                  <View style={s.totRow}>
                    <Text style={s.totLabel}>{labels.shipping}</Text>
                    <Text style={s.totValue}>{money(invoice.shippingFee)}</Text>
                  </View>
                ) : null}
                <View style={s.grand}>
                  <Text style={s.grandText}>{labels.total}</Text>
                  <Text style={s.grandAmount}>{money(totals.grandTotal)}</Text>
                </View>
                {withholdingTaxTotal > 0 ? (
                  <>
                    <View style={s.totRow}>
                      <Text style={s.totLabel}>
                        Withholding Tax ({((invoice.withholdingRateBps ?? 0) / 100).toFixed(2).replace(/\.00$/, '')}%)
                      </Text>
                      <Text style={s.totValue}>-{money(withholdingTaxTotal)}</Text>
                    </View>
                    <View style={[s.grand, { borderTopWidth: 0.75 }]}>
                      <Text style={s.grandText}>Net Payable</Text>
                      <Text style={s.grandAmount}>{money(netPayable)}</Text>
                    </View>
                  </>
                ) : null}
                {paid > 0 ? (
                  <>
                    <View style={s.totRow}>
                      <Text style={s.totLabel}>{labels.amountPaid}</Text>
                      <Text style={s.totValue}>-{money(paid)}</Text>
                    </View>
                    <View style={[s.grand, { borderTopWidth: 0.75 }]}>
                      <Text style={s.grandText}>{labels.balanceDue}</Text>
                      <Text style={s.grandAmount}>{money(totals.balanceDue)}</Text>
                    </View>
                  </>
                ) : null}
              </View>
            </View>

            {invoice.estimateApprovedAt ? (
              <View style={s.signatureBlock} wrap={false}>
                <Text style={s.signatureLabel}>Approved &amp; Signed</Text>
                {invoice.estimateSignatureType === 'drawn' &&
                isEmbeddableImage(invoice.estimateSignatureData ?? undefined) ? (
                  // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt prop
                  <Image
                    src={invoice.estimateSignatureData as string}
                    style={{
                      maxHeight: 46,
                      maxWidth: 190,
                      objectFit: 'contain',
                      marginTop: 4,
                      marginBottom: 4,
                    }}
                  />
                ) : invoice.estimateSignatureData || invoice.estimateApprovedBy ? (
                  <Text style={s.signatureTyped}>
                    {invoice.estimateSignatureData || invoice.estimateApprovedBy}
                  </Text>
                ) : null}
                <Text style={s.signatureMeta}>
                  Signed by {invoice.estimateApprovedBy || 'Client'}
                  {invoice.estimateSignerTitle ? ` (${invoice.estimateSignerTitle})` : ''} ·{' '}
                  {formatSafeDateTime(invoice.estimateApprovedAt, invoice.estimateApprovedAt)}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {watermark ? <Watermark /> : null}
      </Page>
    </Document>
  );
}

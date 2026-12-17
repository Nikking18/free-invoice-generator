import React from 'react';
import { Document, Image, Link as PdfLink, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import type { BusinessProfile, Invoice, PdfTemplateStyle } from '../types';
import type { InvoiceCalculations } from '../calculations';
import { calculateLineItemTotal, formatCurrency, formatDate } from '../calculations';
import { INVOICE_LABELS } from '../i18n/translations';
import { getSanitizedClientName } from '../utils';
import { Watermark } from './Watermark';

interface Theme {
  headingFont: 'NotoSans' | 'NotoSerif';
  pageBorder: boolean;
  headerBand: boolean; // dark full-width header (Bold)
  titleWeight: 400 | 700;
  boxed: boolean; // bordered info boxes & table grid
  accent: string;
  muted: string;
  threeBoxes: boolean; // From / Bill To / Details (Compact)
  pagePadding: number;
}

const THEMES: Record<PdfTemplateStyle, Theme> = {
  classic: { headingFont: 'NotoSerif', pageBorder: true, headerBand: false, titleWeight: 700, boxed: true, accent: '#111827', muted: '#6b7280', threeBoxes: false, pagePadding: 36 },
  minimal: { headingFont: 'NotoSans', pageBorder: false, headerBand: false, titleWeight: 400, boxed: false, accent: '#111827', muted: '#9ca3af', threeBoxes: false, pagePadding: 40 },
  compact: { headingFont: 'NotoSans', pageBorder: false, headerBand: false, titleWeight: 700, boxed: true, accent: '#111827', muted: '#6b7280', threeBoxes: true, pagePadding: 28 },
  modern: { headingFont: 'NotoSans', pageBorder: false, headerBand: false, titleWeight: 700, boxed: false, accent: '#047857', muted: '#6b7280', threeBoxes: false, pagePadding: 36 },
  bold: { headingFont: 'NotoSans', pageBorder: false, headerBand: true, titleWeight: 700, boxed: false, accent: '#111827', muted: '#6b7280', threeBoxes: false, pagePadding: 36 },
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

export function InvoiceDocument({ invoice, profile, totals, templateStyle, currency, watermark, showLogo }: InvoiceDocumentProps) {
  const baseTheme = THEMES[templateStyle] ?? THEMES.classic;
  const customAccent =
    showLogo && profile.brandAccentColor && /^#[0-9a-fA-F]{6}$/.test(profile.brandAccentColor)
      ? profile.brandAccentColor
      : null;
  const theme: Theme = customAccent ? { ...baseTheme, accent: customAccent } : baseTheme;
  const labels = INVOICE_LABELS[invoice.invoiceLanguage || profile.defaultInvoiceLanguage || 'en'] || INVOICE_LABELS.en;
  const money = (n: number) => formatCurrency(n, currency.code, currency.symbol);
  const clientName = getSanitizedClientName(invoice.clientName);
  const logo = showLogo && isEmbeddableImage(profile.logoBase64) ? profile.logoBase64 : null;
  const paid = Math.max(0, totals.grandTotal - totals.balanceDue);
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

  const s = StyleSheet.create({
    page: {
      fontFamily: 'NotoSans',
      fontSize: 9,
      color: '#111827',
      paddingTop: theme.headerBand ? 0 : theme.pagePadding,
      paddingBottom: theme.pagePadding + 18,
      paddingHorizontal: theme.headerBand ? 0 : theme.pagePadding,
    },
    frame: theme.pageBorder ? { borderWidth: 2, borderColor: '#111827', padding: 20, flexGrow: 1 } : { flexGrow: 1 },
    body: theme.headerBand ? { paddingHorizontal: theme.pagePadding, paddingTop: 20 } : {},
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      paddingBottom: 14,
      marginBottom: 14,
      borderBottomWidth: theme.headerBand ? 0 : theme.boxed ? 2 : 1,
      borderBottomColor: theme.boxed ? '#111827' : '#e5e7eb',
      ...(theme.headerBand
        ? { backgroundColor: theme.accent, color: '#ffffff', padding: theme.pagePadding, marginBottom: 0 }
        : {}),
    },
    bizName: { fontFamily: theme.headingFont, fontSize: 14, fontWeight: 700, textTransform: 'uppercase' },
    small: { fontSize: 8.5, lineHeight: 1.45, color: theme.headerBand ? '#d1d5db' : '#374151' },
    title: {
      fontFamily: theme.headingFont,
      fontSize: 24,
      fontWeight: theme.titleWeight,
      letterSpacing: 2,
      textAlign: 'right',
      color: theme.headerBand ? '#ffffff' : theme.accent,
    },
    invNo: { fontSize: 10, fontWeight: 700, textAlign: 'right', marginTop: 2 },
    status: {
      marginTop: 6,
      alignSelf: 'flex-end',
      fontSize: 7.5,
      fontWeight: 700,
      textTransform: 'uppercase',
      paddingVertical: 2,
      paddingHorizontal: 6,
      borderWidth: 1,
      borderColor: theme.headerBand ? '#ffffff' : '#9ca3af',
    },
    infoRow: { flexDirection: 'row', marginBottom: 14 },
    box: {
      flex: 1,
      padding: theme.boxed ? 8 : 0,
      borderWidth: theme.boxed ? 1 : 0,
      borderColor: theme.boxed ? '#d1d5db' : undefined,
      backgroundColor: theme.boxed ? '#f9fafb' : undefined,
    },
    boxLabel: { fontSize: 7, fontWeight: 700, color: theme.muted, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 },
    clientName: { fontSize: 11, fontWeight: 700, marginBottom: 2 },
    metaRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2, borderBottomWidth: 0.5, borderBottomColor: '#e5e7eb' },
    metaLabel: { fontSize: 7.5, fontWeight: 700, color: theme.muted, textTransform: 'uppercase' },
    metaValue: { fontSize: 8.5, fontWeight: 700, textAlign: 'right', maxWidth: '60%' },
    table: { borderWidth: theme.boxed ? 1 : 0, borderColor: '#d1d5db', marginBottom: 14 },
    th: {
      flexDirection: 'row',
      backgroundColor: theme.boxed || theme.headerBand ? '#f3f4f6' : undefined,
      borderBottomWidth: theme.boxed ? 1 : 1.5,
      borderBottomColor: theme.boxed ? '#d1d5db' : '#111827',
    },
    thCell: { fontSize: 7.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, paddingVertical: 6, paddingHorizontal: 6 },
    tr: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: '#e5e7eb' },
    td: { paddingVertical: 6, paddingHorizontal: 6, fontSize: 8.5 },
    colDesc: { flex: 5 },
    colQty: { flex: 1.6, textAlign: 'center' },
    colPrice: { flex: 2, textAlign: 'right' },
    colAmt: { flex: 2, textAlign: 'right' },
    discountNote: { fontSize: 7.5, color: '#047857', marginTop: 1 },
    bottom: { flexDirection: 'row', gap: 14 },
    notes: { flex: 7 },
    noteBlock: { marginBottom: 8, padding: theme.boxed ? 6 : 0, borderWidth: theme.boxed ? 0.5 : 0, borderColor: '#d1d5db' },
    noteText: { fontSize: 8.5, lineHeight: 1.45, color: '#374151' },
    totals: { flex: 5, padding: 8, borderWidth: theme.boxed ? 1 : 0, borderColor: '#9ca3af', backgroundColor: theme.boxed ? '#f9fafb' : undefined },
    totRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
    totLabel: { fontSize: 8.5, color: '#4b5563' },
    totValue: { fontSize: 8.5 },
    grand: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 5, marginTop: 4, borderTopWidth: 1.5, borderTopColor: '#111827' },
    grandText: { fontSize: 11, fontWeight: 700 },
  });

  const metaRows: Array<[string, string]> = [
    [labels.dateIssued, formatDate(invoice.date)],
    [labels.dateDue, formatDate(invoice.dueDate)],
  ];
  if (invoice.paymentTerms) metaRows.push([labels.terms, invoice.paymentTerms]);
  if (invoice.projectTitle) metaRows.push([labels.project, invoice.projectTitle]);
  if (invoice.poNumber) metaRows.push([labels.poNumber, invoice.poNumber]);

  const BusinessBlock = (
    <View style={{ maxWidth: '58%' }}>
      {logo ? (
        // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt prop
        <Image src={logo} style={{ maxHeight: 48, maxWidth: 180, objectFit: 'contain', marginBottom: 6 }} />
      ) : (
        <Text style={s.bizName}>{profile.name || 'YOUR BUSINESS NAME'}</Text>
      )}
      <View style={{ marginTop: 3 }}>
        {logo && profile.name ? <Text style={[s.small, { fontWeight: 700 }]}>{profile.name}</Text> : null}
        {profile.ownerName ? <Text style={s.small}>Attn: {profile.ownerName}</Text> : null}
        {profile.address ? <Text style={s.small}>{profile.address}</Text> : null}
        {profile.email ? <Text style={s.small}>{profile.email}</Text> : null}
        {profile.phone ? <Text style={s.small}>{profile.phone}</Text> : null}
        {profile.website ? <Text style={s.small}>{profile.website}</Text> : null}
        {profile.taxId ? <Text style={s.small}>Tax ID / GST: {profile.taxId}</Text> : null}
      </View>
    </View>
  );

  const ClientBlock = (
    <View style={s.box}>
      <Text style={s.boxLabel}>{labels.billTo}</Text>
      {clientName ? <Text style={s.clientName}>{clientName}</Text> : <Text style={s.noteText}>{labels.noClient}</Text>}
      {invoice.clientCompany ? <Text style={[s.small, { fontWeight: 700 }]}>{invoice.clientCompany}</Text> : null}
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
      title={`${labels.title} ${invoice.invoiceNumber}`}
      author={profile.name || 'freeinvoice.live'}
      creator="freeinvoice.live"
      producer="freeinvoice.live"
    >
      <Page size="A4" style={s.page}>
        <View style={s.frame}>
          {/* Header */}
          <View style={s.header}>
            {BusinessBlock}
            <View>
              <Text style={s.title}>{labels.title}</Text>
              <Text style={s.invNo}>#{invoice.invoiceNumber || 'INV-0000'}</Text>
              <Text style={s.status}>{invoice.status}</Text>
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
                  <Text style={[s.td, { flex: 1, textAlign: 'center', color: '#9ca3af' }]}>{labels.noItems}</Text>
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
                      {item.quantity} {item.unitType}
                    </Text>
                    <Text style={[s.td, s.colPrice]}>{money(item.unitPrice)}</Text>
                    <Text style={[s.td, s.colAmt, { fontWeight: 700 }]}>{money(calculateLineItemTotal(item))}</Text>
                  </View>
                ))
              )}
            </View>

            {/* Notes & totals */}
            <View style={s.bottom} wrap={false}>
              <View style={s.notes}>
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
                    <Text style={s.boxLabel}>PAY ONLINE</Text>
                    <PdfLink src={safePayLink} style={{ fontSize: 8.5, color: theme.accent, textDecoration: 'underline' }}>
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
                    <Text style={[s.totLabel, { color: '#047857' }]}>{labels.discount}</Text>
                    <Text style={[s.totValue, { color: '#047857' }]}>-{money(totals.discountTotal)}</Text>
                  </View>
                ) : null}
                {invoice.taxRate > 0 ? (
                  <View style={s.totRow}>
                    <Text style={s.totLabel}>
                      {labels.tax} ({invoice.taxRate}%)
                    </Text>
                    <Text style={s.totValue}>{money(totals.taxTotal)}</Text>
                  </View>
                ) : null}
                {invoice.shippingFee > 0 ? (
                  <View style={s.totRow}>
                    <Text style={s.totLabel}>{labels.shipping}</Text>
                    <Text style={s.totValue}>{money(invoice.shippingFee)}</Text>
                  </View>
                ) : null}
                <View style={s.grand}>
                  <Text style={s.grandText}>{labels.total}</Text>
                  <Text style={s.grandText}>{money(totals.grandTotal)}</Text>
                </View>
                {paid > 0 ? (
                  <>
                    <View style={s.totRow}>
                      <Text style={s.totLabel}>{labels.amountPaid}</Text>
                      <Text style={s.totValue}>-{money(paid)}</Text>
                    </View>
                    <View style={[s.grand, { borderTopWidth: 0.75 }]}>
                      <Text style={s.grandText}>{labels.balanceDue}</Text>
                      <Text style={s.grandText}>{money(totals.balanceDue)}</Text>
                    </View>
                  </>
                ) : null}
              </View>
            </View>
          </View>
        </View>

        {watermark ? <Watermark /> : null}
      </Page>
    </Document>
  );
}

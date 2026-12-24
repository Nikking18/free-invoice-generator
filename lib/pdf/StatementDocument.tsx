import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { formatCurrency, formatDate } from '../calculations';
import type {
  OpenCurrencyBalance,
  PublicStatementClient,
  StatementInvoiceItem,
} from '../server/statements';
import type { BusinessProfile } from '../types';
import { Watermark } from './Watermark';

export interface StatementDocumentProps {
  profile: BusinessProfile;
  client: PublicStatementClient;
  openInvoices: StatementInvoiceItem[];
  openBalanceByCurrency: Record<string, OpenCurrencyBalance>;
  generatedAtIso: string;
  watermark: boolean;
  showLogo: boolean;
}

function isEmbeddableImage(src?: string): src is string {
  return !!src && /^data:image\/(png|jpe?g);base64,/i.test(src);
}

const s = StyleSheet.create({
  page: {
    fontFamily: 'NotoSans',
    fontSize: 9,
    color: '#0F172A',
    paddingTop: 36,
    paddingBottom: 56,
    paddingHorizontal: 36,
  },
  frame: { flexGrow: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingBottom: 14,
    marginBottom: 14,
    borderBottomWidth: 2,
    borderBottomColor: '#0F172A',
  },
  bizName: {
    fontFamily: 'NotoSerif',
    fontSize: 15,
    fontWeight: 700,
    color: '#0F172A',
  },
  small: {
    fontSize: 8.5,
    lineHeight: 1.45,
    color: '#475569',
  },
  title: {
    fontFamily: 'NotoSerif',
    fontSize: 20,
    fontWeight: 700,
    letterSpacing: 0.8,
    textAlign: 'right',
    color: '#0F172A',
  },
  subMeta: {
    fontSize: 8.5,
    textAlign: 'right',
    marginTop: 4,
    color: '#475569',
  },
  infoRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  box: {
    flex: 1,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 4,
    backgroundColor: '#F8FAFC',
  },
  boxLabel: {
    fontSize: 7,
    fontWeight: 700,
    color: '#64748B',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  clientName: {
    fontSize: 10.5,
    fontWeight: 700,
    color: '#0F172A',
    marginBottom: 2,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 16,
  },
  summaryCard: {
    minWidth: 155,
    flexGrow: 1,
    padding: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 4,
    backgroundColor: '#F8FAFC',
  },
  summaryAmount: {
    fontSize: 15,
    fontWeight: 700,
    color: '#0F172A',
    marginTop: 2,
  },
  summarySub: {
    fontSize: 8,
    color: '#475569',
    marginTop: 3,
  },
  table: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 4,
    marginBottom: 14,
  },
  th: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderBottomWidth: 1,
    borderBottomColor: '#CBD5E1',
  },
  thCell: {
    fontSize: 7.5,
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    paddingVertical: 6.5,
    paddingHorizontal: 6,
    color: '#334155',
  },
  tr: {
    flexDirection: 'row',
    borderBottomWidth: 0.5,
    borderBottomColor: '#E2E8F0',
  },
  td: {
    paddingVertical: 6.5,
    paddingHorizontal: 6,
    fontSize: 8.5,
    color: '#0F172A',
  },
  colNum: { flex: 2.1 },
  colDate: { flex: 1.6 },
  colDue: { flex: 1.6 },
  colStatus: { flex: 1.3 },
  colMoney: { flex: 1.8, textAlign: 'right' },
  emptyBox: {
    padding: 14,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 4,
    backgroundColor: '#ECFDF5',
    marginBottom: 14,
  },
});

export function StatementDocument({
  profile,
  client,
  openInvoices,
  openBalanceByCurrency,
  generatedAtIso,
  watermark,
  showLogo,
}: StatementDocumentProps) {
  const logo = showLogo && isEmbeddableImage(profile.logoBase64) ? profile.logoBase64 : null;
  const currencyBuckets = Object.values(openBalanceByCurrency).sort((a, b) =>
    a.currencyCode.localeCompare(b.currencyCode)
  );
  const generatedDate = generatedAtIso.slice(0, 10);

  return (
    <Document
      title={`Statement — ${client.name || 'Client'}`}
      author={profile.name || 'freeinvoice.live'}
      creator="freeinvoice.live"
      producer="freeinvoice.live"
    >
      <Page size="A4" style={s.page}>
        <View style={s.frame}>
          {/* Header */}
          <View style={s.header}>
            <View style={{ maxWidth: '58%' }}>
              {logo ? (
                // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt prop
                <Image
                  src={logo}
                  style={{ maxHeight: 44, maxWidth: 170, objectFit: 'contain', marginBottom: 6 }}
                />
              ) : (
                <Text style={s.bizName}>{profile.name || 'Your Business Name'}</Text>
              )}
              <View style={{ marginTop: 3 }}>
                {logo && profile.name ? (
                  <Text style={[s.small, { fontWeight: 700, color: '#0F172A' }]}>
                    {profile.name}
                  </Text>
                ) : null}
                {profile.address ? <Text style={s.small}>{profile.address}</Text> : null}
                {profile.email ? <Text style={s.small}>{profile.email}</Text> : null}
                {profile.phone ? <Text style={s.small}>{profile.phone}</Text> : null}
                {profile.taxId ? <Text style={s.small}>Tax ID: {profile.taxId}</Text> : null}
              </View>
            </View>
            <View>
              <Text style={s.title}>CLIENT STATEMENT</Text>
              <Text style={s.subMeta}>Statement Date: {formatDate(generatedDate) || generatedDate}</Text>
              <Text style={s.subMeta}>
                Open Invoices: {openInvoices.length}
              </Text>
            </View>
          </View>

          {/* Client Info */}
          <View style={s.infoRow} wrap={false}>
            <View style={s.box}>
              <Text style={s.boxLabel}>Statement For</Text>
              <Text style={s.clientName}>{client.name || 'Client'}</Text>
              {client.company ? (
                <Text style={[s.small, { fontWeight: 700, color: '#1E293B' }]}>
                  {client.company}
                </Text>
              ) : null}
              {client.address ? <Text style={s.small}>{client.address}</Text> : null}
              {client.email ? <Text style={s.small}>{client.email}</Text> : null}
              {client.phone ? <Text style={s.small}>{client.phone}</Text> : null}
              {client.taxId ? <Text style={s.small}>Tax ID: {client.taxId}</Text> : null}
            </View>
          </View>

          {/* Balance Summary by Currency */}
          {currencyBuckets.length === 0 ? (
            <View style={s.emptyBox} wrap={false}>
              <Text style={[s.boxLabel, { color: '#047857' }]}>Open Balance</Text>
              <Text style={[s.summaryAmount, { color: '#065F46' }]}>
                {formatCurrency(0, profile.defaultCurrency || 'USD', profile.defaultCurrencySymbol || '$')}
              </Text>
              <Text style={[s.summarySub, { color: '#065F46' }]}>
                No open invoices due. Your account is up to date.
              </Text>
            </View>
          ) : (
            <View style={s.summaryGrid} wrap={false}>
              {currencyBuckets.map((bucket) => (
                <View key={bucket.currencyCode} style={s.summaryCard}>
                  <Text style={s.boxLabel}>Open Balance ({bucket.currencyCode})</Text>
                  <Text style={s.summaryAmount}>
                    {formatCurrency(
                      bucket.balanceDue,
                      bucket.currencyCode,
                      bucket.currencySymbol
                    )}
                  </Text>
                  <Text style={s.summarySub}>
                    {bucket.invoiceCount} open{' '}
                    {bucket.invoiceCount === 1 ? 'invoice' : 'invoices'} · Total{' '}
                    {formatCurrency(
                      bucket.invoiced,
                      bucket.currencyCode,
                      bucket.currencySymbol
                    )}{' '}
                    · Paid{' '}
                    {formatCurrency(
                      bucket.paid,
                      bucket.currencyCode,
                      bucket.currencySymbol
                    )}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {/* Open Invoices Table */}
          <View style={s.table}>
            <View style={s.th} fixed>
              <Text style={[s.thCell, s.colNum]}>Invoice #</Text>
              <Text style={[s.thCell, s.colDate]}>Issued</Text>
              <Text style={[s.thCell, s.colDue]}>Due</Text>
              <Text style={[s.thCell, s.colStatus]}>Status</Text>
              <Text style={[s.thCell, s.colMoney]}>Total</Text>
              <Text style={[s.thCell, s.colMoney]}>Paid</Text>
              <Text style={[s.thCell, s.colMoney]}>Balance Due</Text>
            </View>
            {openInvoices.length === 0 ? (
              <View style={s.tr}>
                <Text style={[s.td, { flex: 1, textAlign: 'center', color: '#64748B' }]}>
                  No open invoices due.
                </Text>
              </View>
            ) : (
              openInvoices.map((inv) => (
                <View key={inv.id} style={s.tr} wrap={false}>
                  <Text style={[s.td, s.colNum, { fontWeight: 700 }]}>
                    {inv.invoiceNumber}
                  </Text>
                  <Text style={[s.td, s.colDate]}>
                    {formatDate(inv.issueDate) || inv.issueDate}
                  </Text>
                  <Text style={[s.td, s.colDue]}>
                    {inv.dueDate ? formatDate(inv.dueDate) || inv.dueDate : '—'}
                  </Text>
                  <Text style={[s.td, s.colStatus]}>{inv.status}</Text>
                  <Text style={[s.td, s.colMoney]}>
                    {formatCurrency(inv.grandTotal, inv.currencyCode, inv.currencySymbol)}
                  </Text>
                  <Text style={[s.td, s.colMoney]}>
                    {formatCurrency(inv.amountPaid, inv.currencyCode, inv.currencySymbol)}
                  </Text>
                  <Text style={[s.td, s.colMoney, { fontWeight: 700 }]}>
                    {formatCurrency(inv.balanceDue, inv.currencyCode, inv.currencySymbol)}
                  </Text>
                </View>
              ))
            )}
          </View>
        </View>

        {watermark ? <Watermark /> : null}
      </Page>
    </Document>
  );
}

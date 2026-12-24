import {
  Document,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from '@react-pdf/renderer';
import { registerPdfFonts } from './fonts';

export interface ReceiptDocumentProps {
  businessName: string;
  businessEmail?: string;
  businessAddress?: string;
  clientName: string;
  invoiceNumber: string;
  paymentAmountFormatted: string;
  remainingBalanceFormatted: string;
  isPaidInFull: boolean;
  paidAtFormatted: string;
  methodLabel: string;
  reference?: string;
  receiptId: string;
}

const s = StyleSheet.create({
  page: {
    fontFamily: 'NotoSans',
    fontSize: 10,
    color: '#0F172A',
    padding: 40,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingBottom: 16,
    marginBottom: 20,
    borderBottomWidth: 2,
    borderBottomColor: '#047857',
  },
  eyebrow: {
    fontSize: 8,
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: 1,
    color: '#047857',
    marginBottom: 4,
  },
  title: {
    fontSize: 20,
    fontWeight: 700,
    color: '#0F172A',
  },
  bizName: {
    fontSize: 12,
    fontWeight: 700,
    textAlign: 'right',
    color: '#0F172A',
  },
  bizSub: {
    fontSize: 8.5,
    textAlign: 'right',
    color: '#475569',
    marginTop: 2,
    maxWidth: 210,
  },
  amountBanner: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 6,
    padding: 16,
    marginBottom: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  amountLabel: {
    fontSize: 8.5,
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    color: '#065F46',
  },
  amountValue: {
    fontSize: 22,
    fontWeight: 700,
    color: '#047857',
    marginTop: 3,
  },
  statusBadge: {
    fontSize: 8.5,
    fontWeight: 700,
    textTransform: 'uppercase',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: '#047857',
    color: '#FFFFFF',
  },
  table: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 6,
    marginBottom: 22,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderBottomWidth: 0.75,
    borderBottomColor: '#E2E8F0',
  },
  lastRow: {
    borderBottomWidth: 0,
  },
  label: {
    fontSize: 9,
    color: '#64748B',
    fontWeight: 700,
  },
  val: {
    fontSize: 9.5,
    color: '#0F172A',
    fontWeight: 700,
    textAlign: 'right',
    maxWidth: '60%',
  },
  footer: {
    marginTop: 24,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    fontSize: 8,
    color: '#64748B',
    textAlign: 'center',
  },
});

export function ReceiptDocument(props: ReceiptDocumentProps) {
  return (
    <Document
      title={`Payment Receipt - ${props.invoiceNumber}`}
      author={props.businessName || 'freeinvoice.live'}
      creator="freeinvoice.live"
      producer="freeinvoice.live"
    >
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <View>
            <Text style={s.eyebrow}>Payment Receipt</Text>
            <Text style={s.title}>Thank You</Text>
          </View>
          <View>
            <Text style={s.bizName}>{props.businessName || 'Your Business'}</Text>
            {props.businessEmail ? <Text style={s.bizSub}>{props.businessEmail}</Text> : null}
            {props.businessAddress ? <Text style={s.bizSub}>{props.businessAddress}</Text> : null}
          </View>
        </View>

        <View style={s.amountBanner}>
          <View>
            <Text style={s.amountLabel}>Amount Received</Text>
            <Text style={s.amountValue}>{props.paymentAmountFormatted}</Text>
          </View>
          <Text style={s.statusBadge}>
            {props.isPaidInFull ? 'Paid in Full' : 'Payment Recorded'}
          </Text>
        </View>

        <View style={s.table}>
          <View style={s.row}>
            <Text style={s.label}>Invoice Number</Text>
            <Text style={s.val}>{props.invoiceNumber}</Text>
          </View>
          <View style={s.row}>
            <Text style={s.label}>Received From</Text>
            <Text style={s.val}>{props.clientName || 'Client'}</Text>
          </View>
          <View style={s.row}>
            <Text style={s.label}>Payment Date</Text>
            <Text style={s.val}>{props.paidAtFormatted}</Text>
          </View>
          <View style={s.row}>
            <Text style={s.label}>Payment Method</Text>
            <Text style={s.val}>{props.methodLabel}</Text>
          </View>
          {props.reference ? (
            <View style={s.row}>
              <Text style={s.label}>Reference</Text>
              <Text style={s.val}>{props.reference}</Text>
            </View>
          ) : null}
          <View style={s.row}>
            <Text style={s.label}>Remaining Balance</Text>
            <Text style={s.val}>{props.remainingBalanceFormatted}</Text>
          </View>
          <View style={[s.row, s.lastRow]}>
            <Text style={s.label}>Receipt ID</Text>
            <Text style={s.val}>{props.receiptId}</Text>
          </View>
        </View>

        <Text style={s.footer}>
          Issued via freeinvoice.live · Official payment confirmation for invoice {props.invoiceNumber}.
        </Text>
      </Page>
    </Document>
  );
}

export async function renderPaymentReceiptPdf(
  props: ReceiptDocumentProps
): Promise<Buffer> {
  registerPdfFonts();
  return renderToBuffer(<ReceiptDocument {...props} />);
}

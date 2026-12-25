import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import {
  serializeClientsToCsv,
  serializeCreditNotesToCsv,
  serializeInvoicesCsvByFormat,
  serializePaymentsToCsv,
  serializeTaxSummaryToCsv,
  type CsvExportFormat,
} from '../../../../../lib/csvExport';
import { getEntitlements } from '../../../../../lib/entitlements';
import { policyFor, renderInvoicePdf } from '../../../../../lib/pdf/render';
import { writeAuditLog } from '../../../../../lib/server/audit';
import { ensureDbReady } from '../../../../../lib/server/db';
import * as schema from '../../../../../lib/server/db/schema';
import {
  ApiError,
  handleApiError,
} from '../../../../../lib/server/http';
import { assertPermission } from '../../../../../lib/server/permissions';
import { enforceRateLimit } from '../../../../../lib/server/rateLimit';
import { safeFileName } from '../../../../../lib/server/renderRequest';
import {
  applyIssuerSnapshot,
  serializeClient,
  serializeInvoice,
  serializeProfile,
} from '../../../../../lib/server/serializers';
import { requireOrgContext } from '../../../../../lib/server/session';
import { getObjectStorage } from '../../../../../lib/server/storage';
import {
  buildWorkspaceTaxSummary,
  resolveTaxPeriodFilter,
} from '../../../../../lib/server/taxSummary';
import {
  createStoreZip,
  sanitizeZipEntryName,
  type ZipEntryInput,
} from '../../../../../lib/server/zipWriter';
import { serializeCreditNote, serializePayment } from '../../../../../lib/server/payments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Hard per-request cap to prevent serverless memory/timeout spikes on large workspaces. */
const MAX_EXPORT_PACK_PDFS = 100;
const MAX_EXPORT_ATTACHMENTS_BYTES = 25 * 1024 * 1024; // 25 MB total attachments cap per ZIP

function parseCsvFormat(raw: string | null): CsvExportFormat {
  const val = (raw || 'standard').trim().toLowerCase();
  if (val === 'standard' || val === 'qbo' || val === 'xero') return val;
  throw new ApiError(400, 'validation_error', 'csvFormat must be standard, qbo, or xero.');
}

export async function GET(req: Request) {
  try {
    const ctx = await requireOrgContext(req);
    assertPermission(ctx, 'invoice:read');
    assertPermission(ctx, 'client:read');

    await enforceRateLimit({
      key: `export-pack:${ctx.organization.id}`,
      limit: 10,
      windowSeconds: 300,
      req,
    });

    const { searchParams } = new URL(req.url);
    const csvFormat = parseCsvFormat(searchParams.get('csvFormat'));
    const includeDrafts = searchParams.get('includeDrafts') === 'true';

    const period = resolveTaxPeriodFilter({
      taxYear: searchParams.get('taxYear'),
      regime: searchParams.get('regime'),
      from: searchParams.get('from'),
      to: searchParams.get('to'),
    });

    const db = await ensureDbReady();
    const conditions = [eq(schema.invoices.organizationId, ctx.organization.id)];
    if (period.startDate) {
      conditions.push(gte(schema.invoices.issueDate, period.startDate));
    }
    if (period.endDate) {
      conditions.push(lte(schema.invoices.issueDate, period.endDate));
    }

    const [invRows, profileRow, clientRows, taxSummary] = await Promise.all([
      db
        .select()
        .from(schema.invoices)
        .where(and(...conditions))
        .orderBy(asc(schema.invoices.issueDate), asc(schema.invoices.createdAt)),
      ctx.scoped.getDefaultProfile(),
      ctx.scoped.listClients(),
      buildWorkspaceTaxSummary(db, ctx.organization.id, {
        taxYear: searchParams.get('taxYear'),
        regime: searchParams.get('regime'),
        from: searchParams.get('from'),
        to: searchParams.get('to'),
        includeDrafts,
      }),
    ]);

    const filteredRows = invRows.filter((inv) => {
      if (!includeDrafts && inv.status === 'Draft') return false;
      return true;
    });
    const invoiceIds = filteredRows.map((i) => i.id);

    const [lineRows, attachmentRows, paymentRows, creditRows] = await Promise.all([
      invoiceIds.length > 0
        ? db
            .select()
            .from(schema.invoiceLineItems)
            .where(
              and(
                eq(schema.invoiceLineItems.organizationId, ctx.organization.id),
                inArray(schema.invoiceLineItems.invoiceId, invoiceIds)
              )
            )
            .orderBy(asc(schema.invoiceLineItems.position))
        : Promise.resolve([]),
      invoiceIds.length > 0
        ? db
            .select()
            .from(schema.invoiceAttachments)
            .where(
              and(
                eq(schema.invoiceAttachments.organizationId, ctx.organization.id),
                inArray(schema.invoiceAttachments.invoiceId, invoiceIds)
              )
            )
            .orderBy(asc(schema.invoiceAttachments.createdAt))
        : Promise.resolve([]),
      invoiceIds.length > 0
        ? db
            .select()
            .from(schema.payments)
            .where(
              and(
                eq(schema.payments.organizationId, ctx.organization.id),
                inArray(schema.payments.invoiceId, invoiceIds)
              )
            )
            .orderBy(asc(schema.payments.paidAt))
        : Promise.resolve([]),
      invoiceIds.length > 0
        ? db
            .select()
            .from(schema.creditNotes)
            .where(
              and(
                eq(schema.creditNotes.organizationId, ctx.organization.id),
                inArray(schema.creditNotes.invoiceId, invoiceIds)
              )
            )
            .orderBy(asc(schema.creditNotes.createdAt))
        : Promise.resolve([]),
    ]);

    const linesByInv = new Map<string, Array<typeof schema.invoiceLineItems.$inferSelect>>();
    for (const li of lineRows) {
      const list = linesByInv.get(li.invoiceId) ?? [];
      list.push(li);
      linesByInv.set(li.invoiceId, list);
    }

    const invMetaById = new Map<string, { invoiceNumber: string; clientName: string }>();
    const serializedInvoices = filteredRows.map((row) => {
      invMetaById.set(row.id, {
        invoiceNumber: row.invoiceNumber,
        clientName: row.clientSnapshot?.name || '',
      });
      return serializeInvoice(row, linesByInv.get(row.id) ?? []);
    });

    const baseProfile = serializeProfile(profileRow);
    const entitlements = getEntitlements(ctx.effectivePlan);
    const storage = getObjectStorage();

    if (entitlements.logoOnExport && profileRow?.logoStorageKey) {
      try {
        const storedLogo = await storage.get(profileRow.logoStorageKey);
        if (storedLogo) {
          baseProfile.logoBase64 = `data:image/png;base64,${storedLogo.body.toString('base64')}`;
        }
      } catch {
        // Non-fatal: continue without logo
      }
    }

    const zipEntries: ZipEntryInput[] = [];
    const renderPolicy = policyFor(ctx.effectivePlan);
    const pdfRows = filteredRows.slice(0, MAX_EXPORT_PACK_PDFS);
    const truncated = filteredRows.length > MAX_EXPORT_PACK_PDFS;

    // 1. Render invoice PDFs (capped safely at MAX_EXPORT_PACK_PDFS)
    for (let i = 0; i < pdfRows.length; i += 1) {
      const row = pdfRows[i];
      const inv = serializedInvoices[i];
      const effectiveProfile = applyIssuerSnapshot(baseProfile, row.issuerSnapshot);
      const pdfBuf = await renderInvoicePdf(inv, effectiveProfile, renderPolicy);
      zipEntries.push({
        name: `invoices/${safeFileName(inv.invoiceNumber)}`,
        data: pdfBuf,
      });
    }

    // 2. Supporting file attachments (bounded by total byte guardrail)
    let attachmentBytesIncluded = 0;
    let attachmentsOmitted = 0;
    for (const att of attachmentRows) {
      if (attachmentBytesIncluded + att.sizeBytes > MAX_EXPORT_ATTACHMENTS_BYTES) {
        attachmentsOmitted += 1;
        continue;
      }
      try {
        const stored = await storage.get(att.storageKey);
        if (!stored) continue;
        if (
          attachmentBytesIncluded + stored.body.byteLength >
          MAX_EXPORT_ATTACHMENTS_BYTES
        ) {
          attachmentsOmitted += 1;
          continue;
        }
        attachmentBytesIncluded += stored.body.byteLength;
        const invNum = sanitizeZipEntryName(
          invMetaById.get(att.invoiceId)?.invoiceNumber || att.invoiceId
        );
        const safeAttName = sanitizeZipEntryName(att.fileName);
        zipEntries.push({
          name: `attachments/${invNum}/${safeAttName}`,
          data: stored.body,
        });
      } catch {
        attachmentsOmitted += 1;
      }
    }

    // 3. Reports & Accounting CSV Ledgers
    const taxSummaryCsv = serializeTaxSummaryToCsv(
      period,
      Object.values(taxSummary.byCurrency)
    );
    zipEntries.push({
      name: 'reports/tax-summary.csv',
      data: taxSummaryCsv,
    });

    const invoicesCsv = serializeInvoicesCsvByFormat(
      serializedInvoices,
      csvFormat,
      baseProfile
    );
    zipEntries.push({
      name: `ledgers/invoices-${csvFormat}.csv`,
      data: invoicesCsv,
    });

    const paymentsCsv = serializePaymentsToCsv(
      paymentRows.map((p) => {
        const sp = serializePayment(p);
        const meta = p.invoiceId ? invMetaById.get(p.invoiceId) : undefined;
        return {
          ...sp,
          invoiceNumber: meta?.invoiceNumber || '',
          clientName: meta?.clientName || '',
        };
      })
    );
    zipEntries.push({
      name: 'ledgers/payments.csv',
      data: paymentsCsv,
    });

    const clientNameById = new Map(clientRows.map((c) => [c.id, c.name]));
    const creditsCsv = serializeCreditNotesToCsv(
      creditRows.map((cn) => {
        const sc = serializeCreditNote(cn);
        const invMeta = cn.invoiceId ? invMetaById.get(cn.invoiceId) : undefined;
        return {
          ...sc,
          invoiceNumber: invMeta?.invoiceNumber || '',
          clientName: invMeta?.clientName || (cn.clientId ? clientNameById.get(cn.clientId) || '' : ''),
        };
      })
    );
    zipEntries.push({
      name: 'ledgers/credit-notes.csv',
      data: creditsCsv,
    });

    const clientsCsv = serializeClientsToCsv(clientRows.map(serializeClient));
    zipEntries.push({
      name: 'ledgers/clients.csv',
      data: clientsCsv,
    });

    if (truncated || attachmentsOmitted > 0) {
      const noticeLines = [
        'FreeInvoice Tax-Period & Offboarding Export Summary',
        `Period: ${period.label} (${period.startDate || 'All Time'} to ${period.endDate || 'Present'})`,
        `Invoices in CSV ledgers: ${filteredRows.length}`,
        `Invoice PDFs bundled: ${pdfRows.length}`,
      ];
      if (truncated) {
        noticeLines.push(
          `Note: PDF bundling is capped at ${MAX_EXPORT_PACK_PDFS} PDFs per ZIP request to prevent timeouts. Narrow the date range (from/to) to export remaining PDFs.`
        );
      }
      if (attachmentsOmitted > 0) {
        noticeLines.push(
          `Note: ${attachmentsOmitted} supporting attachment(s) exceeded the 25 MB per-ZIP cap and were omitted.`
        );
      }
      zipEntries.push({
        name: 'README_EXPORT_SUMMARY.txt',
        data: noticeLines.join('\r\n'),
      });
    }

    const zipBuffer = createStoreZip(zipEntries);

    await writeAuditLog({
      organizationId: ctx.organization.id,
      actorUserId: ctx.user.id,
      actorType: 'user',
      actorRole: ctx.role,
      action: 'export.pack_downloaded',
      entityType: 'organization',
      entityId: ctx.organization.id,
      diff: {
        period: period.label,
        startDate: period.startDate,
        endDate: period.endDate,
        csvFormat,
        invoiceCount: filteredRows.length,
        pdfCount: pdfRows.length,
        truncated,
      },
      req,
    });

    const safePeriodSlug = (period.label || 'all')
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase();

    return new Response(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="freeinvoice-export-pack-${safePeriodSlug || 'workspace'}.zip"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Export-Invoice-Count': String(filteredRows.length),
        'X-Export-Pdf-Count': String(pdfRows.length),
        'X-Export-Truncated': truncated ? 'true' : 'false',
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

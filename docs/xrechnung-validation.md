# XRechnung 3.0 / EN 16931 Offline Validation Harness (R1b T-R1b-04)

> **HARD BLOCKER:** **German Impressum/GDPR legal review remains a hard blocker before any Germany-targeted marketing.**
> Exported XML files remain labeled **XRechnung Draft** (`hintXRechnungDraft` in `lib/i18n/translations.ts`). Do **not** market or represent output as statutory, KoSIT-certified XRechnung 3.0 until full JVM KoSIT validation returns 0 errors against official scenario files and legal review clears.

## Scope & Safety Guardrails

- Strictly **offline / CI-only** harness (`scripts/validate-xrechnung.mjs` and `lib/__tests__/xrechnungKosit.test.ts`). Zero runtime network calls, zero binary/JAR downloads.
- Pure-Node safe XML tokenizer/parser rejecting `<!DOCTYPE`, `<!ENTITY`, `<!ATTLIST`, `<!ELEMENT`, `<!NOTATION`, external entities/XXE, unexpected processing instructions, `CDATA`, illegal control characters, duplicate/malformed attributes, and unescaped `&`/`<`.
- When local `java` and `KOSIT_VALIDATOR_JAR` are both installed, KoSIT runs offline with JVM hardening flags (`-Djavax.xml.accessExternalDTD=`, `-Djavax.xml.accessExternalSchema=`, `-Djavax.xml.accessExternalStylesheet=`).
- Local environment check (`2026-12-23`):
  - JDK 17 found at `C:\src\jdk-17\bin\java.exe`
  - `xmllint`: not installed
  - `KOSIT_VALIDATOR_JAR`: not installed locally

## How to Run

### Offline Structural + EN 16931 / XRechnung 3.0 Check (Default)

```bash
node scripts/validate-xrechnung.mjs
npx vitest run lib/__tests__/xrechnung.test.ts lib/__tests__/xrechnungKosit.test.ts
```

### Validate Arbitrary XML Files Offline

```bash
node scripts/validate-xrechnung.mjs path/to/invoice1.xml path/to/invoice2.xml
```

### With Local KoSIT Validator JAR in CI (Offline)

```bash
KOSIT_VALIDATOR_JAR=/path/to/validationtool-standalone.jar \
KOSIT_SCENARIOS_XML=/path/to/scenarios.xml \
node scripts/validate-xrechnung.mjs path/to/invoice.xml
```

## Canonical Fixtures Validated (7)

1. `01-standard-de-19-sepa`: Standard German `19%` MwSt (`S`) with SEPA IBAN (`PaymentMeansCode 58`)
2. `02-kleinunternehmer-19-ustg`: `§19 UStG` Kleinunternehmer (`E`, `0%`, exemption reason + note)
3. `03-reverse-charge-13b-ustg`: `§13b UStG` Reverse Charge (`AE`, `0%`, buyer VAT ID + exemption reason)
4. `04-discount-and-shipping`: Invoice-level discount (`ChargeIndicator=false`) + shipping (`ChargeIndicator=true`)
5. `05-mixed-taxable-and-zero-rated`: Multi-line mixed taxable (`S`) & zero-rated (`Z`) items with discount + shipping (`SEK`)
6. `06-secondary-tax-canada-qst`: Secondary tax (Canada GST `5%` + QST `9.975%` additive subtotal — EN 16931 math checked; `BR-S-08` dual-tax warning reported)
7. `07-xml-escaping-injection-safety`: Special characters (`<>&"'`), control characters, and `<!DOCTYPE` / `<!ENTITY` injection strings

## Rules Checked

- **XML Security & Well-Formedness:** `XML-SEC-01` (DTD/DOCTYPE/ENTITY/XXE rejected), `XML-SEC-02` (extra PIs / CDATA rejected), `XML-SEC-03` (illegal control characters / char refs rejected), `XML-WF-01..04` (UTF-8 declaration, escaping, attributes, tag balance, single root)
- **UBL 2.1 Namespaces & Ordering:** `UBL-NS-01` (OASIS Invoice-2, `cac`, `cbc` URIs), `UBL-ORDER-01` (`PostalAddress` and `Contact` child sequence order)
- **EN 16931 Core:** `BR-01`..`BR-11`, `BR-16`, `BR-16-AMT`
- **Calculation & Totals:** `BR-CO-10` (line sum), `BR-CO-11` (allowance sum), `BR-CO-12` (charge sum), `BR-CO-13` (tax-exclusive total), `BR-CO-14` (tax total = sum of subtotals), `BR-CO-15` (tax-inclusive total), `BR-CO-16` (payable = inclusive - prepaid + rounding), `BR-CO-17` (subtotal tax = round(base * rate / 100)), `BR-CO-18` (at least one subtotal), `BR-CO-25` (`PayableAmount > 0` requires `DueDate` or `PaymentTerms/Note`)
- **VAT Category Breakdowns:** `BR-S-01`, `BR-S-08`, `BR-S-09`, `BR-Z-01`, `BR-Z-08`, `BR-Z-09`, `BR-E-01`, `BR-E-08`, `BR-E-09`, `BR-E-10`, `BR-AE-01`, `BR-AE-08`, `BR-AE-09`, `BR-AE-10`
- **XRechnung 3.0 (`BR-DE-*`):** `BR-DE-1` (`PaymentMeans`), `BR-DE-2` (Seller `Contact`), `BR-DE-3`/`BR-DE-4` (Seller `CityName`/`PostalZone`), `BR-DE-5`/`BR-DE-6`/`BR-DE-7` (Seller `Contact/Name`, `Telephone`, `ElectronicMail`), `BR-DE-8`/`BR-DE-9` (Buyer `CityName`/`PostalZone`), `BR-DE-15` (`BuyerReference` / Leitweg-ID), `BR-DE-17` (`InvoiceTypeCode` in `{326, 380, 384, 389, 875, 876, 877}`), `BR-DE-21` (`CustomizationID === urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0`), `BR-DE-23-a` (SEPA `58` requires IBAN in `PayeeFinancialAccount/ID`)

## Findings (TDD RED -> GREEN)

### Fixed in `lib/xrechnung.ts`

1. **`BR-DE-2` / `BR-DE-5` (Seller Contact & `BT-41` Name missing):** `renderPartyXml` previously omitted `<cac:Contact>` when phone and email were both blank and never emitted `<cbc:Name>`. Fixed to always emit `<cac:Contact>` for `AccountingSupplierParty` with `<cbc:Name>` (`profile.ownerName || profile.name || 'Seller'`) in strict UBL 2.1 order (`Name`, `Telephone`, `ElectronicMail`). Missing phone/email are **not** fabricated.
2. **`BR-DE-3` / `BR-DE-4` / `BR-DE-8` / `BR-DE-9` (`PostalAddress` missing `CityName` / `PostalZone`):** `renderPartyXml` previously flattened the entire address into `<cbc:StreetName>`. Added `parsePostalAddress()` to extract EU (`10117 Berlin`, `111 22 Stockholm`), US/CA (`Austin, TX 78701`, `Montreal, QC H2Y 1Z3`), and single-line comma-separated city values in strict UBL 2.1 order (`StreetName`, `CityName`, `PostalZone`, `Country`). Unknown postal codes are left blank rather than fabricated.
3. **`BR-S-08` / `BR-Z-08` (mixed taxable + zero-rated invoice-level discount mismatch):** On Fixture 5 (`1000` taxable `S 25%` + `200` zero-rated `Z 0%`, `10%` discount `120`, shipping `50`), `lib/xrechnung.ts` previously assigned all `120` discount to `S 25%`, producing `S 25%` base `900 != 880` and `Z 0%` base `230 != 250`. Fixed to split `AllowanceCharge(false)` proportionally into `S` (`100.00`) and `Z` (`20.00`), preserving `BR-CO-11` (`120.00`) and reconciling both `BR-S-08` (`900.00`) and `BR-Z-08` (`230.00`) without altering `calculateInvoiceTotals`.
4. **`BR-Z-08` / `AE` / `E` shipping & zero-rate subtotal consistency:** Fixed `taxableBase` for `primaryCat.code === 'Z'` to equal `taxExclusiveAmount`, allowed `AE`/`E` invoices with shipping to emit a matching `Z 0%` `TaxSubtotal` for `safeShipping`, and skipped emitting an empty phantom `S` `TaxSubtotal` when all lines are zero-rated.

### Deferred / Honest Limitations (Do NOT Claim Full Compliance)

1. **Dual additive taxes (Fixture 6 — Canada GST `5%` + QST `9.975%`):** EN 16931 allows only one VAT category/rate per `InvoiceLine` (`BT-151`/`BT-152`). `BR-CO-14`, `BR-CO-15`, `BR-CO-16`, and `BR-CO-17` pass, but `BR-S-08` strictly fails (reported as an explicit diagnostic warning in Fixture 6 mode, and as a hard error in strict mode). Dual-tax North American invoices must **not** be filed as XRechnung 3.0.
2. **Line-level discount representation (`InvoiceLine/Price`):** `li.discount` reduces `LineExtensionAmount`, while `<cac:Price><cbc:PriceAmount>` emits the pre-discount unit price without a line-level `<cac:AllowanceCharge>`. Deferred for full KoSIT Schematron (`PEPPOL-EN16931-R120` / `BR-DEC-23`) verification.
3. **User-supplied mandatory fields:** Seller phone (`BR-DE-6`), Seller email (`BR-DE-7`), Buyer Leitweg-ID (`BR-DE-15` for German B2G), and unstructured addresses without postal codes are intentionally **not** fabricated.
4. **Full XSD + KoSIT Schematron JVM validation:** Not executed locally because `KOSIT_VALIDATOR_JAR` and official XRechnung 3.0 `scenarios.xml` are not installed. Wire them into CI using the command above before changing any compliance claim beyond **XRechnung Draft**.
5. **UI copy verification:** `lib/i18n/translations.ts` keeps `hintXRechnungDraft` ("Draft EN 16931 / XRechnung 3.0 XML — validate before statutory filing"). No unverified compliance claims were added.

## Verification Output (`2026-12-23`)

- **RED run (before `lib/xrechnung.ts` fix):** `0/7 passed, 7 failed` — caught `BR-DE-3`, `BR-DE-4`, `BR-DE-5`, `BR-DE-8`, `BR-DE-9` on all 7 fixtures, plus `BR-S-08` / `BR-Z-08` on Fixture 5 and the `BR-S-08` dual-tax warning on Fixture 6.
- **GREEN run (after `lib/xrechnung.ts` fix):** `7/7 passed, 0 failed` (`VALIDATOR_EXIT=0`, Fixture 6 emitting expected `BR-S-08` warning), `KoSIT binary: NOT INSTALLED LOCALLY (offline structural + EN 16931 BR-* check ran instead)`.
- **Vitest:** `lib/__tests__/xrechnung.test.ts` (8 tests) + `lib/__tests__/xrechnungKosit.test.ts` (6 tests) — `14 passed (14)` (`VITEST_EXIT=0`).

# Free Invoice — VOLT LEDGER Design System (`DESIGN.md`)

Brand world: **VOLT LEDGER** — Deep Forest Canopy (`#112A1F`) + Electric Volt Lime (`#9FE870`) + Pure Crisp Paper (`#FFFFFF`) + Warm-Sage Studio Mat (`#ECF2ED`).

## 1. Visual Principles
- **Committed Color Identity:** Marketing heroes, app command bars, and footers live inside Deep Forest (`#112A1F` / `#0B1F16`). Working paper sheets stay pure `#FFFFFF` so print/PDF accuracy never drifts.
- **Anti-Slop Discipline:** Zero glowing rings, zero sparkle eyebrow pills above `<h1>`, zero mesh gradients, zero duplicate navigation chrome, max 2 visible inline actions per ledger row plus `More ⋯`, and `min-h-[44px]` touch targets on mobile.
- **Contrast Rule:** Electric Volt Lime (`#9FE870`) is always paired with Deepest Forest ink (`#0B1F16`). Never put white text on `#9FE870`.
- **Honest Numbers:** Single-currency scoping on every dashboard total, aging bar, pipeline stage, and velocity chart. Largest-remainder percentages always sum to `100.0%`. All financial numerals use `tabular-nums`.

## 2. Color Tokens
| Token | Hex / Value | Usage |
| --- | --- | --- |
| `--forest` | `#112A1F` | Primary brand dark surface (hero, command bar, pricing highlight) |
| `--forest-deep` | `#0B1F16` | Deepest plane, footer, ink on `#9FE870` buttons |
| `--forest-surface` | `#163628` | Elevated card on dark forest |
| `--forest-soft` | `#1B3E2E` | Interactive pill surface on dark forest (e.g., Smart Paste) |
| `--forest-line` | `rgba(203, 224, 210, 0.14)` | Subtle hairlines on dark forest surfaces |
| `--volt` | `#9FE870` | Primary accent CTA, seam beam, active nav underline |
| `--volt-hover` | `#B1F087` | Hover state for primary volt actions |
| `--volt-tint` | `#EBF9E1` | Soft active tint on light surfaces |
| `--white` | `#FFFFFF` | Paper sheets, studio inspector, light cards |
| `--canvas-bg` | `#F5F8F5` | Default app/editorial page background |
| `--sage-mist` | `#EFF5F0` | Subtle band alternating surface |
| `--mat` | `#ECF2ED` | Dot-grid studio mat behind editable invoice paper |
| `--border` | `#D4DFD7` | Primary light border |
| `--ink` | `#0D1912` | Primary body/heading ink on light surfaces |
| `--ink-muted` | `#4A5D52` | Secondary copy (WCAG AA on white & sage) |
| `--mist-text` | `#CBE0D2` | Secondary copy on dark forest |
| `--mist-dim` | `#8EB29C` | Metadata captions on dark forest |
| `--live-green` | `#1A6E35` | Settled / verified / zero-fee text on light surfaces |
| `--loss-coral` | `#FF7B6B` | Fee drain callout on dark forest |
| `--amber` / `--amber-bg` | `#B46208` / `#FEF4E4` | Pending / 1–30d aging warnings |
| `--rust` / `--rust-bg` | `#B91C1C` / `#FDECE9` | Overdue / destructive actions on light surfaces |

## 3. Typography (`next/font/google`)
- **Display (`--font-display`):** `Bricolage Grotesque` (600, 700, 800; tight `-0.03em` to `-0.045em` tracking)
- **UI & Body (`--font-sans`):** `Figtree` (400, 500, 600, 700, 800; `tabular-nums` for amounts)
- **Monospace Metadata (`--font-mono`):** `Martian Mono` (400, 500, 600; invoice IDs, currencies, aging shares, shortcuts)
- **Classic PDF / Signatures (`--font-serif`):** `Instrument Serif` (400 normal + italic)

## 4. Brand Mark (`components/BrandMark.tsx`)
Custom geometric **Split-Zero / Notched-Ledger** mark representing `0%` platform fee and a crisp invoice notch. Always rendered via `<BrandMark variant="dark" | "light" />` with React `useId()` so inline SVG masks never collide.

## 5. Layout Modes
- **Marketing / Persuade (`/`, `/pricing`, `/compare`, `/alternatives`):** Sticky `64px` `<MarketingHeader />`, committed Deep Forest hero, crisp white/sage alternating bands, `<SiteFooter />`.
- **Pipeline / Internal App (`/dashboard`, `/settings/billing`, `/settings/team`, `/admin`):** `56px` `<VoltAppNav />` Deep Forest command bar with Volt-Lime active underline.
- **Direct-On-Paper Studio (`/builder`):** Unified Deep Forest `<Header />`, single slim command strip, 68% warm-sage dot-grid mat (`.bg-studio-mat`) with directly editable crisp `#FFFFFF` paper sheet + 32% right-hand pure-white Studio Inspector.
- **Editorial / Legal (`/blog`, `/answers`, `/tools`, `/privacy`, `/terms`, `/dpa`, `/refund-policy`, `/accessibility`):** Crisp `<BlogHeader />`, generous readable prose width, `<SiteFooter />`.
- **Client Portals (`/i/[token]`, `/s/[token]`):** Warm-sage studio mat with crisp white paper sheet, `.no-print` controls, and subtle PLG attribution footer.

## 6. Print & Accessibility Invariants
- `@media print` forces `#FFFFFF` background, pure black ink, `.no-print` hidden, and preserves `.preview-watermarked` / `.preview-no-logo-export` security locks.
- Every route exposes `<main id="main-content">` for the global skip link.
- Diagonal hatched bar utility (`.aging-hatch-overdue`) encodes overdue aging status by texture as well as color (colorblind-safe).

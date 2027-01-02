# EgretBill

> **Private, no-signup invoice & billing platform** for freelancers, agencies, contractors, and small businesses. Create, manage, and export professional PDF invoices in your browser. Drafts stay on your device in guest mode; optional cloud accounts sync across devices.

[![Live Demo](https://img.shields.io/badge/Live_Demo-egretbill.com-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://www.egretbill.com)
[![Built with Next.js](https://img.shields.io/badge/Next.js_15-000000?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org/)
[![React 19](https://img.shields.io/badge/React_19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)

---

## 🌐 Live Application

- **Website:** [https://www.egretbill.com/](https://www.egretbill.com/)

---

## ✨ Features

- 🔒 **Private Guest Mode:** No sign-up required. Business profile, clients and invoice history stay in your browser (IndexedDB). PDFs are generated on the server and never stored.
- 🧾 **Crisp Vector PDFs:** Server-side rendering with `@react-pdf/renderer` and bundled Noto fonts (₹ € £ ¥ supported), selectable text, small files.
- 🛡️ **Fair-Use Limits:** Guests get 2 watermarked PDFs per day per network, enforced on the server with a privacy-preserving daily IP fingerprint and Cloudflare Turnstile bot protection.
- 🎨 **5 Templates:** Classic, Minimal and Compact for everyone; Modern and Bold for Pro and Business.
- 👥 **Client Management Directory:** Save recurring client details for 1-click invoice auto-fill.
- 📦 **Item & Service Library:** Pre-save standard line items, unit pricing, and default taxes.
- 📊 **Saved Invoices & Status Tracking:** Per-currency dashboard totals; Draft, Sent, Paid, Overdue and Cancelled filters.
- 🌍 **Multi-Currency & 4 PDF Languages:** Per-invoice currency (18 ISO currencies) and English-only UI (with EN/ES/FR/DE PDF output).
- 💾 **Backup & Restore:** Export everything as JSON, restore on any device, and schedule automatic backups that run on every tab.

### Plans

| Plan | Price | Invoices / PDFs | Watermark | Logo on PDF |
| :--- | :--- | :--- | :--- | :--- |
| Guest | Free, no login | 2 watermarked PDFs / day | Yes | No |
| Free account | $0 | 10 clean PDFs / month | No | Preview only |
| Pro | $15/mo or $144/yr | Unlimited | No | Yes |
| Business | $35/mo or $336/yr (includes 3 seats, +$7/mo or +$60/yr per extra seat) | Unlimited | No | Yes |

All plans include **0% EgretBill platform fees** on invoices, Payment Links, and bank transfers.


---

## 🛠️ Tech Stack

- **Framework:** [Next.js 15](https://nextjs.org/) (App Router)
- **Library:** [React 19](https://react.dev/)
- **Language:** [TypeScript](https://www.typescriptlang.org/)
- **Styling:** [TailwindCSS 4](https://tailwindcss.com/)
- **Icons:** [Lucide React](https://lucide.dev/)
- **PDF Generation:** [@react-pdf/renderer](https://react-pdf.org/) (server-side, Node.js route)
- **Rate limiting:** [Upstash Redis](https://upstash.com/) + [Cloudflare Turnstile](https://www.cloudflare.com/products/turnstile/)
- **Storage:** Browser IndexedDB & LocalStorage (guest mode)
- **Testing:** [Vitest](https://vitest.dev/)
- **Deployment:** [Vercel](https://vercel.com/)

---

## 🚀 Getting Started (Local Development)

### Prerequisites
- **Node.js:** v22.0.0 or higher (pinned in `.nvmrc` and `package.json`)
- **npm** (standard package manager; `package-lock.json` is the single canonical lockfile)

### Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com/Nikking18/egretbill.git
   cd egretbill
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure environment variables (optional for local development):**
   ```bash
   cp .env.example .env.local
   ```
   Without keys, guest limits use an in-memory counter and the bot check is skipped. See `.env.example` for details.

4. **Start the local development server:**
   ```bash
   npm run dev
   ```

5. **Open in Browser:**
   Navigate to [http://localhost:3000](http://localhost:3000) in your web browser.

### Checks

```bash
npm run typecheck   # TypeScript
npm run lint        # ESLint
npm test            # Vitest unit tests (includes real PDF rendering)
npm run build       # Production build
```

---

## 📂 Project Structure

```text
egretbill/
├── app/
│   ├── api/pdf/            # Server PDF rendering + guest quota endpoints
│   ├── blog/               # SEO knowledge hub
│   ├── privacy/            # Privacy policy
│   ├── layout.tsx          # Root layout & metadata
│   └── page.tsx            # Main application tab views & layout
├── assets/fonts/           # Noto Sans / Noto Serif TTFs embedded in PDFs
├── components/
│   ├── templates/          # HTML preview templates (Classic, Minimal, Compact, Modern, Bold)
│   ├── InvoiceBuilder.tsx  # Live invoice builder & previewer
│   ├── SavedInvoices.tsx   # Invoice history dashboard
│   ├── QuotaBanner.tsx     # Guest daily allowance notice
│   ├── TurnstileWidget.tsx # Invisible bot check
│   └── ...
├── hooks/
│   └── useAutoBackupScheduler.ts # Background JSON backups on every tab
└── lib/
    ├── entitlements.ts     # Plan rules (single source of truth)
    ├── invoiceDefaults.ts  # New-invoice factory
    ├── pdf/                # Server PDF document, fonts, watermark
    ├── server/             # IP fingerprint, quota, Turnstile, request validation
    ├── pdfClient.ts        # Browser side of PDF download
    ├── db.ts               # IndexedDB database manager
    └── __tests__/          # Vitest unit tests
```

---

## 🛠️ Operations & Runbooks

- [Deploy & Incident Runbook](docs/runbooks/deploy-and-incident.md) — Vercel rollback, database migration rollback, Autopilot kill switches, Dodo billing recovery, and health checks.
- [Backup & Restore Runbook](docs/runbooks/backup-restore.md) — Neon PITR, read-only logical backups, and `app_runtime` least-privilege checks.

---

## ☕ Support & Feedback

If you find this tool helpful, consider supporting independent open-source development:

- 💬 **Share Suggestions:** [Submit Feedback Form](https://docs.google.com/forms/d/e/1FAIpQLScUP7c8Av1NXwCB5oKcO51P0cdisGfSnpc8kVa6osjpa37jZQ/viewform?usp=header)

---

## 👨‍💻 Author

Created with ❤️ by **Nikhil Khanpara**

- **GitHub:** [@Nikking18](https://github.com/Nikking18)
- **LinkedIn:** [Nikhil Khanpara](https://www.linkedin.com/in/nikhilkhanpara/)
- **Twitter / X:** [@nikhilkhanpara](https://x.com/nikhilkhanpara)

---

## 📄 License

This project is open-source and available under the [MIT License](LICENSE).

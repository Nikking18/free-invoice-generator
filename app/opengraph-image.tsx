import { ImageResponse } from 'next/og';

export const runtime = 'edge';
export const alt = 'Free Invoice — Private No-Signup PDF Invoice Generator & Cloud Billing';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 60%, #064E3B 100%)',
          color: '#FFFFFF',
          padding: '64px 72px',
          fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        }}
      >
        {/* Top brand badge */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div
              style={{
                width: '52px',
                height: '52px',
                borderRadius: '14px',
                background: '#FFFFFF',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <div style={{ width: '24px', height: '4px', background: '#0F172A', borderRadius: '4px' }} />
              <div style={{ width: '16px', height: '4px', background: '#10B981', borderRadius: '4px' }} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '28px', fontWeight: 800, letterSpacing: '-0.02em' }}>
                Free Invoice
              </span>
              <span style={{ fontSize: '18px', color: '#94A3B8' }}>www.freeinvoice.live</span>
            </div>
          </div>

          <div
            style={{
              padding: '10px 20px',
              borderRadius: '999px',
              background: 'rgba(16, 185, 129, 0.18)',
              border: '1px solid rgba(52, 211, 153, 0.45)',
              color: '#6EE7B7',
              fontSize: '18px',
              fontWeight: 700,
            }}
          >
            No Signup Required
          </div>
        </div>

        {/* Main headline */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', maxWidth: '960px' }}>
          <div
            style={{
              fontSize: '58px',
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: '-0.03em',
            }}
          >
            Professional PDF Invoices in 60 Seconds.
          </div>
          <div style={{ fontSize: '26px', color: '#CBD5E1', lineHeight: 1.4 }}>
            Private browser guest mode, watermark-free cloud sync, direct Email &amp; WhatsApp delivery, and multi-seat teams.
          </div>
        </div>

        {/* Bottom factual strip */}
        <div
          style={{
            display: 'flex',
            gap: '20px',
            borderTop: '1px solid rgba(148, 163, 184, 0.25)',
            paddingTop: '28px',
          }}
        >
          {[
            { label: 'Guest Mode', value: '$0 · 2 PDFs/day' },
            { label: 'Free Account', value: '$0 · 10 clean PDFs/mo' },
            { label: 'Pro Plan', value: '$10/mo · Unlimited' },
            { label: 'Business Plan', value: '$19.99/mo · 3 Seats' },
          ].map((item) => (
            <div
              key={item.label}
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                background: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                borderRadius: '14px',
                padding: '14px 18px',
              }}
            >
              <span style={{ fontSize: '14px', color: '#94A3B8', fontWeight: 600 }}>
                {item.label}
              </span>
              <span style={{ fontSize: '19px', color: '#FFFFFF', fontWeight: 700 }}>
                {item.value}
              </span>
            </div>
          ))}
        </div>
      </div>
    ),
    size
  );
}

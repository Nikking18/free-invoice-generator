import { Resend } from 'resend';

export interface DevMagicLinkEntry {
  email: string;
  url: string;
  createdAt: number;
  expiresAt: number;
}

declare global {
  var __figDevMagicLinks: Map<string, DevMagicLinkEntry> | undefined;
}

const DEV_LINK_TTL_MS = 10 * 60 * 1000;

export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

export function isDevMagicLinkEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && !isResendConfigured();
}

/** Dev-only: retrieve the latest magic link for an email when Resend is not configured. */
export function getDevMagicLink(email: string): DevMagicLinkEntry | null {
  if (!isDevMagicLinkEnabled()) return null;
  const entry = globalThis.__figDevMagicLinks?.get(email.toLowerCase().trim());
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return entry;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export async function sendMagicLinkEmail({
  email,
  url,
}: {
  email: string;
  url: string;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('RESEND_API_KEY is required in production to send magic-link emails.');
    }
    const store = (globalThis.__figDevMagicLinks ??= new Map());
    const now = Date.now();
    store.set(email.toLowerCase().trim(), {
      email,
      url,
      createdAt: now,
      expiresAt: now + DEV_LINK_TTL_MS,
    });
    console.info(`\n[auth][dev-magic-link] Sign-in link for ${email}:\n${url}\n`);
    return;
  }

  const resend = new Resend(apiKey);
  const from = process.env.EMAIL_FROM_AUTH || 'FreeInvoice <auth@mail.freeinvoice.live>';
  const safeHref = escapeHtmlAttr(url);

  const { error } = await resend.emails.send({
    from,
    to: email,
    subject: 'Sign in to FreeInvoice',
    text: `Click this link to sign in to your FreeInvoice workspace (expires in 10 minutes):\n\n${url}\n\nIf you didn't request this email, you can safely ignore it.`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #111827;">
        <h2 style="margin: 0 0 12px; font-size: 20px;">Sign in to FreeInvoice</h2>
        <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.5; color: #374151;">
          Click the button below to access your cloud invoice workspace. This link expires in 10 minutes.
        </p>
        <a href="${safeHref}" style="display: inline-block; background: #111827; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 4px; font-weight: 600; font-size: 14px;">
          Sign in to FreeInvoice
        </a>
        <p style="margin: 24px 0 0; font-size: 12px; color: #6b7280;">
          If you did not request this sign-in link, you can safely ignore this email.
        </p>
      </div>
    `,
  });

  if (error) {
    console.error('[email] Resend magic link error:', error);
    throw new Error('Failed to send sign-in email. Please try again.');
  }
}

export async function sendTeamInviteEmail({
  email,
  organizationName,
  inviterName,
  role,
  inviteUrl,
}: {
  email: string;
  organizationName: string;
  inviterName: string;
  role: string;
  inviteUrl: string;
}): Promise<{ delivered: boolean }> {
  const apiKey = process.env.RESEND_API_KEY;

  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      console.error('[email] RESEND_API_KEY missing; team invite email could not be delivered.');
      return { delivered: false };
    }
    const store = (globalThis.__figDevMagicLinks ??= new Map());
    const now = Date.now();
    store.set(`invite:${email.toLowerCase().trim()}`, {
      email,
      url: inviteUrl,
      createdAt: now,
      expiresAt: now + DEV_LINK_TTL_MS,
    });
    console.info(`\n[team][dev-invite] Invitation link for ${email} (${role} @ ${organizationName}):\n${inviteUrl}\n`);
    return { delivered: true };
  }

  const resend = new Resend(apiKey);
  const from = process.env.EMAIL_FROM_AUTH || 'FreeInvoice <auth@mail.freeinvoice.live>';
  const safeHref = escapeHtmlAttr(inviteUrl);
  const safeOrg = escapeHtmlAttr(organizationName);
  const safeInviter = escapeHtmlAttr(inviterName);
  const safeRole = escapeHtmlAttr(role);

  const { error } = await resend.emails.send({
    from,
    to: email,
    subject: `${inviterName} invited you to ${organizationName} on FreeInvoice`,
    text: `${inviterName} invited you to join "${organizationName}" on FreeInvoice as a ${role}.\n\nAccept your invitation (expires in 7 days):\n${inviteUrl}\n\nIf you weren't expecting this invitation, you can ignore this email.`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 500px; margin: 0 auto; padding: 24px; color: #111827;">
        <h2 style="margin: 0 0 12px; font-size: 20px;">You&apos;re invited to ${safeOrg}</h2>
        <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.5; color: #374151;">
          <strong>${safeInviter}</strong> invited you to collaborate on invoices in <strong>${safeOrg}</strong> with the <strong>${safeRole}</strong> role.
        </p>
        <a href="${safeHref}" style="display: inline-block; background: #111827; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 4px; font-weight: 600; font-size: 14px;">
          Accept Invitation
        </a>
        <p style="margin: 24px 0 0; font-size: 12px; color: #6b7280;">
          This invitation expires in 7 days. Sign in with <strong>${escapeHtmlAttr(email)}</strong> to join the workspace.
        </p>
      </div>
    `,
  });

  if (error) {
    console.error('[email] Resend team invite error:', error);
    return { delivered: false };
  }
  return { delivered: true };
}

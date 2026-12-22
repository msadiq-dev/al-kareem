import type { Metadata } from 'next';
import Link from 'next/link';
import { Shield } from 'lucide-react';
import { PublicShell } from '../../components/PublicShell';
import { getServerAuthState } from '../../lib/auth';
import { getPublicStorefrontData } from '../../lib/publicStore';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await getPublicStorefrontData();
  return {
    title: `Privacy & Advisory AI Policy | ${settings.shopName}`,
    description: `How ${settings.shopName} handles CNIC documents, payment proofs, optional Google Gemini advisory AI checks, chat history deletion, and data retention.`,
  };
}

export default async function PrivacyPolicyPage() {
  const [{ settings }, auth] = await Promise.all([
    getPublicStorefrontData(),
    getServerAuthState(),
  ]);

  return (
    <PublicShell
      settings={settings}
      activeRoute="support"
      userRole={auth.status === 'authenticated' ? auth.user.role : null}
    >
      <section className="container page-section stack-lg">
        <div className="card stack-md">
          <div className="row-wrap">
            <Shield size={22} className="icon-primary" />
            <h1 className="page-title">Privacy &amp; Advisory AI Policy</h1>
          </div>
          <p className="text-sm text-muted prose-copy">
            {settings.shopName} respects your privacy. All personal records, CNIC photos, and payment screenshots are collected strictly to evaluate installment (kist) applications, issue digital receipts, and manage active customer accounts.
          </p>

          <div className="stack-md text-sm">
            <div className="stack-xs">
              <h2 className="card-title">1. What Advisory AI Features Do</h2>
              <p className="text-muted prose-copy">
                Optional AI features only assist with image readability and mismatch checks:
              </p>
              <ul className="stack-xs text-muted list-disc-compact">
                <li>
                  <strong>Document Quality Check:</strong> Looks only for blur, glare, cropped edges, wrong document side, or whether typed CNIC digits match the uploaded card photo.
                </li>
                <li>
                  <strong>Payment Screenshot Check:</strong> Reads visible transaction ID, amount, and receiver text to help spot possible mismatches before the owner inspects your bank or wallet app.
                </li>
                <li>
                  <strong>Strictly Advisory:</strong> AI outputs never confirm document authenticity, never verify payments, and never approve or reject any application. Every final decision is made manually by the shop owner.
                </li>
              </ul>
            </div>

            <div className="stack-xs">
              <h2 className="card-title">2. Third-Party Providers Processing Images &amp; Media</h2>
              <ul className="stack-xs text-muted list-disc-compact">
                <li>
                  <strong>Cloudinary:</strong> Hosts uploaded files. Customer CNIC images and payment proofs are stored with private <code>authenticated</code> access and served only through short-lived server-signed URLs.
                </li>
                <li>
                  <strong>Google Gemini (Google AI Studio API):</strong> Processes optional document/screenshot quality checks and store assistant queries strictly on our server—your browser never sends keys or files directly to Google Gemini. Extracted CNIC numbers are checked in memory only and are never saved to database logs.
                </li>
              </ul>
            </div>

            <div className="stack-xs">
              <h2 className="card-title">3. Consent Is Completely Optional</h2>
              <p className="text-muted prose-copy">
                AI document clarity checks are <strong>off by default</strong> and require your explicit opt-in consent. You can enable or withdraw consent at any time in{' '}
                <Link href="/account" className="badge-text-primary text-underline">
                  Customer Portal → Profile &amp; AI Consent
                </Link>{' '}
                or during Step 4 of the installment application form. Declining AI checks does not block or delay your installment application.
              </p>
            </div>

            <div className="stack-xs">
              <h2 className="card-title">4. How to Delete Chat History</h2>
              <p className="text-muted prose-copy">
                You can delete your conversation with the Store Assistant at any time by opening the chat widget in the bottom-right corner and clicking the <strong>&ldquo;Delete my chat&rdquo;</strong> button, which permanently removes stored messages for your session.
              </p>
            </div>

            <div className="stack-xs">
              <h2 className="card-title">5. Data Retention Schedule</h2>
              <ul className="stack-xs text-muted list-disc-compact">
                <li>
                  <strong>Store Assistant Chat History:</strong> Automatically deleted after <strong>30 days</strong> (or immediately when you click &ldquo;Delete my chat&rdquo;).
                </li>
                <li>
                  <strong>Masked AI Usage Logs:</strong> Kept for up to <strong>90 days</strong> with CNIC and phone patterns redacted.
                </li>
                <li>
                  <strong>Application Documents, Ledgers &amp; Receipts:</strong> Retained securely during the active installment contract and for accounting/legal record keeping until account completion and deletion/anonymization request at the showroom desk.
                </li>
              </ul>
            </div>
          </div>

          <div className="row-wrap pt-sm">
            <Link href="/terms" className="btn btn-outline btn-sm">
              Read Installment Terms &amp; Conditions
            </Link>
            <Link href="/support" className="btn btn-primary btn-sm">
              Contact Showroom Support
            </Link>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}

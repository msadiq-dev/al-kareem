import type { Metadata } from 'next';
import Link from 'next/link';
import { FileText } from 'lucide-react';
import { PublicShell } from '../../components/PublicShell';
import { getServerAuthState } from '../../lib/auth';
import { formatRs } from '../../lib/installment';
import { getPublicStorefrontData } from '../../lib/publicStore';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await getPublicStorefrontData();
  return {
    title: `Installment Terms & Conditions | ${settings.shopName}`,
    description: `Clear monthly kist installment rules, advance requirements, grace window, late fees, and early settlement policy for ${settings.shopName}.`,
  };
}

export default async function TermsPage() {
  const [{ settings }, auth] = await Promise.all([
    getPublicStorefrontData(),
    getServerAuthState(),
  ]);

  const lateFeeSummary =
    settings.lateFee.type === 'none'
      ? 'No late fee'
      : settings.lateFee.type === 'perDay'
      ? `${formatRs(settings.lateFee.amount)} per late day`
      : formatRs(settings.lateFee.amount);

  return (
    <PublicShell
      settings={settings}
      activeRoute="support"
      userRole={auth.status === 'authenticated' ? auth.user.role : null}
    >
      <section className="container page-section stack-lg">
        <div className="card stack-md">
          <div className="row-wrap">
            <FileText size={22} className="icon-primary" />
            <h1 className="page-title">Installment Terms &amp; Conditions</h1>
          </div>
          <p className="text-sm text-muted prose-copy">
            All cash and monthly installment (kist) plans offered by {settings.shopName} ({settings.address}, {settings.city}) follow fixed, written terms recalculated on our server before final owner approval.
          </p>

          <div className="stack-md text-sm text-muted">
            <div className="stack-xs">
              <h2 className="card-title text-main">1. Advance Deposit &amp; Fixed Kist Pricing</h2>
              <ul className="stack-xs list-disc-compact">
                <li>
                  Default minimum advance deposit is <strong>{settings.minAdvancePercent}%</strong> (certain categories or fixed plans may require a specific minimum advance shown on the calculator).
                </li>
                <li>
                  Total installment payable, monthly kist amount, and last-month adjustment are locked before product delivery with zero compounding interest.
                </li>
                <li>
                  All application terms, stock availability, and kist schedules are confirmed manually by the shop owner prior to delivery.
                </li>
              </ul>
            </div>

            <div className="stack-xs">
              <h2 className="card-title text-main">2. Required Documents &amp; Guarantors</h2>
              <ul className="stack-xs list-disc-compact">
                <li>Applicant CNIC (front &amp; back) and recent passport-size photo.</li>
                <li>Two valid local guarantors with complete CNIC and active mobile contact numbers.</li>
              </ul>
            </div>

            <div className="stack-xs">
              <h2 className="card-title text-main">3. Monthly Due Dates, Grace Window &amp; Payment Verification</h2>
              <ul className="stack-xs list-disc-compact">
                <li>Monthly kists fall due every 30 days starting from the first due date set at delivery.</li>
                <li>
                  Each due date carries a <strong>{settings.graceDays}-day</strong> grace period. After the grace window passes, a single late fee ({lateFeeSummary}) may apply to that overdue kist.
                </li>
                <li>
                  Payments submitted online via JazzCash, Easypaisa, or Bank IBFT remain <strong>Pending Verification</strong> until the owner personally confirms funds in the shop account and issues an official receipt.
                </li>
              </ul>
            </div>

            <div className="stack-xs">
              <h2 className="card-title text-main">4. Early Settlement &amp; Ownership Documents</h2>
              <ul className="stack-xs list-disc-compact">
                <li>
                  Early full settlement may qualify for up to a <strong>{settings.earlySettlementRebatePercent}%</strong> markup rebate upon shop owner approval.
                </li>
                <li>
                  For motorcycles and vehicles, registration smart cards, biometric files, and clearance NOC are handed over once total payable balance reaches Rs. 0.
                </li>
              </ul>
            </div>

            <div className="stack-xs">
              <h2 className="card-title text-main">5. Advisory AI Disclaimer</h2>
              <p className="prose-copy">
                Any AI document clarity warning, screenshot comparison, chatbot reply, or recommendation is purely advisory and never creates a binding quote, payment receipt confirmation, or credit approval. Read our{' '}
                <Link href="/privacy" className="badge-text-primary text-underline">
                  Privacy &amp; Advisory AI Policy
                </Link>{' '}
                for full details.
              </p>
            </div>
          </div>

          <div className="row-wrap pt-sm">
            <Link href="/privacy" className="btn btn-outline btn-sm">
              Read Privacy &amp; AI Policy
            </Link>
            <Link href="/calculator" className="btn btn-primary btn-sm">
              Open Live Kist Calculator
            </Link>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}

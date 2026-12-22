import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';

export default function ForbiddenPage() {
  return (
    <main className="main-content">
      <section className="container page-section stack-md">
        <div className="card stack-md">
          <div className="row-wrap">
            <ShieldAlert size={22} className="text-danger" />
            <h1 className="page-title">This area is for the shop owner</h1>
          </div>
          <p className="text-sm text-muted">
            Customer accounts cannot open the Admin Console. Return to your My Kist portal to view your plans and payments.
          </p>
          <div className="row-wrap">
            <Link href="/account" className="btn btn-primary">
              Back to My Kist
            </Link>
            <Link href="/" className="btn btn-outline">
              Back to Storefront
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}

import React, { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, MapPin, Phone, Shield } from 'lucide-react';
import { buildWhatsAppLink } from '../lib/installment';
import type { ShopSettings } from '../types/store';

interface SupportPagesProps {
  settings: ShopSettings;
  onMessageSubmitted: () => Promise<void>;
}

export const SupportPages: React.FC<SupportPagesProps> = ({ settings, onMessageSubmitted }) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  async function submitContact(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError('');
    setSent(false);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'message', name, phone, message }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.message || json.error || 'Could not send message.');
      } else {
        setSent(true);
        setName('');
        setPhone('');
        setMessage('');
        await onMessageSubmitted();
      }
    } catch {
      setError('Network error sending message.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="container page-section stack-lg">
      <div className="split-2col">
        {/* Contact Details + Map */}
        <div className="card stack-md">
          <div>
            <h1 className="page-title">Visit or Contact Al-Sadie</h1>
            <p className="text-sm text-muted prose-copy mt-sm-tight">
              Trusted electronics, motorcycles, and appliances showroom serving families with clear cash and kist plans.
            </p>
          </div>

          <div className="stack-sm text-sm">
            <div className="row-nowrap-top">
              <MapPin size={18} className="icon-primary icon-offset-top" />
              <div>
                <p className="fw-700">Showroom Address</p>
                <p className="text-muted prose-copy">{settings.address}, {settings.city}</p>
                <a
                  href={
                    settings.mapLink ||
                    `https://maps.google.com/?q=${encodeURIComponent(`${settings.address}, ${settings.city}`)}`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs badge-text-primary inline-tap-link"
                >
                  Open in Google Maps
                </a>
              </div>
            </div>

            <div className="row-nowrap-top">
              <Phone size={18} className="icon-primary icon-offset-top" />
              <div>
                <p className="fw-700">Phone &amp; Timings</p>
                {settings.phones.length > 0 && (
                  <p className="font-mono-num text-muted">{settings.phones.join(' · ')}</p>
                )}
                <p className="text-xs text-muted">{settings.timings}</p>
              </div>
            </div>
          </div>

          {settings.whatsapp && (
            <div>
              <a
                href={buildWhatsAppLink(settings.whatsapp, 'Assalam-o-Alaikum Al-Sadie, I have a question.')}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
              >
                Message on WhatsApp
              </a>
            </div>
          )}
        </div>

        {/* Contact Form -> feeds Admin Smart Inbox */}
        <form onSubmit={submitContact} className="card stack-sm">
          <div>
            <h2 className="card-title">Send Us a Message</h2>
            <p className="text-xs text-muted prose-copy mt-xs">
              Messages go straight to our shop inbox (with automatic spam filtering and smart priority sorting).
            </p>
          </div>

          {sent && (
            <div className="alert alert-success">
              <CheckCircle2 size={18} className="shrink-0" />
              <span>Shukriya! Your message has been received by Al-Sadie.</span>
            </div>
          )}
          {error && <div className="alert alert-danger">{error}</div>}

          <div className="stack-sm">
            <div>
              <label htmlFor="support-name" className="label">Your Name</label>
              <input
                id="support-name"
                name="name"
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input"
              />
            </div>
            <div>
              <label htmlFor="support-phone" className="label">Mobile / WhatsApp Number</label>
              <input
                id="support-phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="03xx-xxxxxxx"
                className="input font-mono-num"
              />
            </div>
            <div>
              <label htmlFor="support-msg" className="label">Inquiry or Complaint</label>
              <textarea
                id="support-msg"
                name="message"
                required
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Ask about stock, kist plans, or payment help..."
                className="textarea"
              />
            </div>
            <button type="submit" disabled={sending} className="btn btn-primary btn-full">
              {sending ? 'Sending...' : 'Send Message'}
            </button>
          </div>
        </form>
      </div>

      {/* FAQ + Installment Terms + Privacy & AI Transparency */}
      <div className="split-3col">
        <div className="card stack-sm">
          <h3 className="card-title">Frequently Asked Questions</h3>
          <dl className="stack-sm text-xs">
            <div>
              <dt className="fw-700">What documents are required for kist?</dt>
              <dd className="text-muted prose-copy mt-xs-tight">
                Applicant CNIC (front &amp; back), recent photo, and 2 guarantors with CNICs.
              </dd>
            </div>
            <div>
              <dt className="fw-700">How do I pay my monthly kist from home?</dt>
              <dd className="text-muted prose-copy mt-xs-tight">
                Transfer via JazzCash, Easypaisa, or Meezan Bank IBFT and upload your TID &amp; screenshot under My Kist.
              </dd>
            </div>
            <div>
              <dt className="fw-700">Can I settle my account early?</dt>
              <dd className="text-muted prose-copy mt-xs-tight">
                Yes! Early settlement includes up to {settings.earlySettlementRebatePercent}% markup rebate subject to shop review.
              </dd>
            </div>
          </dl>
        </div>

        <div className="card stack-sm">
          <h3 className="card-title">Installment Terms</h3>
          <ul className="stack-xs text-xs text-muted">
            <li>Minimum advance is {settings.minAdvancePercent}% (may vary by product category).</li>
            <li>Fixed total installment price is agreed in writing before delivery; no hidden compound interest.</li>
            <li>Monthly kists fall due 30 days after delivery with a {settings.graceDays}-day grace window.</li>
            <li>Bike registration smart cards &amp; NOC are handed over upon 100% completion.</li>
          </ul>
          <Link href="/terms" className="text-xs badge-text-primary text-underline">
            Read full Installment Terms &amp; Conditions →
          </Link>
        </div>

        <div className="card stack-sm">
          <div className="row-wrap">
            <Shield size={18} className="icon-primary" />
            <h3 className="card-title">Privacy &amp; Advisory AI Policy</h3>
          </div>
          <ul className="stack-xs text-xs text-muted">
            <li>CNIC images and payment proofs are stored privately in Cloudinary strictly for owner review and receipts.</li>
            <li>Optional AI checks run server-side via Google Gemini only for blur, missing corners, or typed digit/TID mismatches.</li>
            <li>Consent is completely optional; AI never confirms document authenticity, verifies payments, or approves applications.</li>
            <li>Chat history expires after 30 days (or anytime via &ldquo;Delete my chat&rdquo;); masked AI logs expire after 90 days.</li>
          </ul>
          <Link href="/privacy" className="text-xs badge-text-primary text-underline">
            Read full Privacy &amp; AI Policy →
          </Link>
        </div>
      </div>
    </section>
  );
};

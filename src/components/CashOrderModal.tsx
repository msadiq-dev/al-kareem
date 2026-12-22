'use client';

import React, { useState } from 'react';
import { X } from 'lucide-react';
import { formatRs } from '../lib/installment';
import type { Product } from '../types/store';

interface CashOrderModalProps {
  product: Product | null;
  onClose: () => void;
}

export function CashOrderModal({ product, onClose }: CashOrderModalProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Peshawar');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  if (!product) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!product || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'cash_order',
          name,
          phone,
          city,
          address,
          productName: product.name,
          amount: product.cashPrice,
          message: note || `Cash order for ${product.name}`,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
      } | null;
      if (!res.ok || !json?.success) {
        setError(json?.message || 'Could not submit cash order.');
        return;
      }
      setDone(`Cash order received for ${product.name}. Our rider will call ${phone}.`);
      setName('');
      setPhone('');
      setAddress('');
      setNote('');
    } catch {
      setError('Network error submitting cash order.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Order on Cash">
      <form onSubmit={handleSubmit} className="modal-dialog">
        <div className="modal-header">
          <div>
            <h3 className="card-title">Order on Cash — {product.name}</h3>
            <p className="font-mono-num text-sm badge-text-primary">
              Cash Total: {formatRs(product.cashPrice)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cash order"
            className="icon-btn"
          >
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">
          {done ? (
            <div className="stack-sm">
              <div className="alert alert-success">{done}</div>
              <button type="button" onClick={onClose} className="btn btn-outline btn-full">
                Close
              </button>
            </div>
          ) : (
            <div className="stack-sm">
              {error && <div className="alert alert-danger">{error}</div>}
              <div>
                <label htmlFor="cash-name" className="label">Full Name</label>
                <input
                  id="cash-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  required
                  placeholder="Full Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="cash-phone" className="label">Mobile / WhatsApp</label>
                <input
                  id="cash-phone"
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  placeholder="Mobile / WhatsApp (03xx-xxxxxxx)"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="input font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="cash-city" className="label">City</label>
                <input
                  id="cash-city"
                  name="city"
                  type="text"
                  autoComplete="address-level2"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="cash-addr" className="label">Delivery Address</label>
                <input
                  id="cash-addr"
                  name="address"
                  type="text"
                  autoComplete="street-address"
                  required
                  placeholder="Delivery Address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="cash-note" className="label">Delivery Note (optional)</label>
                <input
                  id="cash-note"
                  name="note"
                  type="text"
                  autoComplete="off"
                  placeholder="Preferred call or delivery time"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="input"
                />
              </div>
              <button type="submit" disabled={busy} className="btn btn-primary btn-full">
                {busy ? 'Submitting...' : 'Confirm Cash Order Request'}
              </button>
            </div>
          )}
        </div>
      </form>
    </div>
  );
}

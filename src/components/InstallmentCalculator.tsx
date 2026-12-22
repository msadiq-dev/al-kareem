import React, { useEffect, useMemo, useState } from 'react';
import { COPY } from '../lib/i18n';
import {
  calculateInstallment,
  formatRs,
  getEffectiveMinAdvance,
  getProductPlans,
} from '../lib/installment';
import type { CalculatedTerms, Category, Lang, Product, ShopSettings } from '../types/store';

interface InstallmentCalculatorProps {
  product: Product;
  category?: Category;
  settings: ShopSettings;
  lang: Lang;
  onApply: (terms: CalculatedTerms) => void;
  onCashOrder: (product: Product) => void;
}

export const InstallmentCalculator: React.FC<InstallmentCalculatorProps> = ({
  product,
  category,
  settings,
  lang,
  onApply,
  onCashOrder,
}) => {
  const t = COPY[lang].calc;
  const plans = useMemo(
    () => getProductPlans(product, settings, category?.maxInstallmentMonths),
    [product, settings, category?.maxInstallmentMonths]
  );

  const minPct = product.minAdvancePercent ?? settings.minAdvancePercent;
  const minAdvance = useMemo(
    () => getEffectiveMinAdvance(product.cashPrice, product, settings),
    [product, settings]
  );
  const maxAdvance = Math.max(minAdvance, product.cashPrice - 1000);

  const [advance, setAdvance] = useState<number>(minAdvance);
  const [selectedMonths, setSelectedMonths] = useState<number>(
    plans.find((p) => p.months === 12)?.months || plans[0]?.months || 12
  );

  useEffect(() => {
    setAdvance(minAdvance);
    setSelectedMonths(plans.find((p) => p.months === 12)?.months || plans[0]?.months || 12);
  }, [product.id, minAdvance, plans]);

  const activePlan = plans.find((p) => p.months === selectedMonths) || plans[0];
  const isFixedAdvanceLocked = activePlan?.advanceMode === 'fixed';
  const effectiveSliderMin =
    activePlan && typeof activePlan.advance === 'number'
      ? Math.min(minAdvance, activePlan.advance)
      : minAdvance;

  const terms = useMemo(() => {
    if (!activePlan) return null;
    try {
      return calculateInstallment(
        product.cashPrice,
        advance,
        activePlan,
        minPct,
        product.minAdvance
      );
    } catch {
      return null;
    }
  }, [product.cashPrice, advance, activePlan, minPct, product.minAdvance]);

  if (!product.installmentAvailable || !terms) {
    return (
      <div className="card stack-sm">
        <h3 className="card-title">Cash Purchase Only</h3>
        <p className="text-sm text-muted prose-copy">
          This item is offered at our lowest direct cash price ({formatRs(product.cashPrice)}).
        </p>
        <button
          type="button"
          onClick={() => onCashOrder(product)}
          className="btn btn-primary btn-full"
        >
          {t.cashOrderBtn} — {formatRs(product.cashPrice)}
        </button>
      </div>
    );
  }

  const minLabel = isFixedAdvanceLocked
    ? `Fixed Advance: ${formatRs(terms.advance)}`
    : product.minAdvance?.type === 'fixed'
    ? `Min Advance ${formatRs(effectiveSliderMin)}`
    : `Min Advance ${minPct}% (${formatRs(effectiveSliderMin)})`;

  return (
    <div className="card stack-md">
      <div className="row-between divider-bottom">
        <h3 className="card-title">{t.title}</h3>
        <span className="font-mono-num text-xs badge-text-primary">{minLabel}</span>
      </div>

      {/* Advance input + slider */}
      <div className="stack-xs">
        <div className="row-between">
          <label htmlFor="calc-advance" className="label mb-0">
            {t.advanceLabel}
          </label>
          <span className="font-mono-num text-sm badge-text-primary">
            {formatRs(terms.advance)} ({terms.advancePercent}%)
          </span>
        </div>
        {isFixedAdvanceLocked && (
          <div className="alert alert-info text-xs">
            <span>
              Fixed advance required for this {terms.months}-month plan: <strong>{formatRs(terms.advance)}</strong>
            </span>
          </div>
        )}
        <input
          id="calc-advance"
          name="advanceRange"
          type="range"
          min={effectiveSliderMin}
          max={maxAdvance}
          step={500}
          disabled={isFixedAdvanceLocked}
          value={terms.advance}
          onChange={(e) => setAdvance(Number(e.target.value))}
          className="range-slider"
        />
        <div className="advance-input-row">
          <input
            id="calc-advance-number"
            name="advanceAmount"
            type="number"
            aria-label="Advance amount in PKR"
            min={effectiveSliderMin}
            max={maxAdvance}
            step={500}
            disabled={isFixedAdvanceLocked}
            value={isFixedAdvanceLocked ? terms.advance : advance}
            onChange={(e) => setAdvance(Number(e.target.value) || effectiveSliderMin)}
            className="input font-mono-num"
          />
          <button
            type="button"
            disabled={isFixedAdvanceLocked}
            onClick={() =>
              setAdvance(
                activePlan && typeof activePlan.advance === 'number'
                  ? activePlan.advance
                  : minAdvance
              )
            }
            className="btn btn-outline btn-sm"
          >
            {isFixedAdvanceLocked
              ? 'Locked'
              : activePlan && typeof activePlan.advance === 'number' && activePlan.advance !== minAdvance
              ? `Reset ${formatRs(activePlan.advance)}`
              : product.minAdvance?.type === 'fixed'
              ? `Reset ${formatRs(minAdvance)}`
              : `Reset ${minPct}%`}
          </button>
        </div>
      </div>

      {/* Duration selector */}
      <div>
        <p className="label">{t.durationLabel}</p>
        <div className="calc-duration-grid">
          {plans.map((p) => {
            const active = p.months === terms.months;
            return (
              <button
                key={p.months}
                type="button"
                onClick={() => {
                  setSelectedMonths(p.months);
                  if (p.advanceMode !== 'fixed' && typeof p.advance === 'number') {
                    setAdvance(p.advance);
                  }
                }}
                className={`tab-chip ${active ? 'tab-chip--active' : ''}`}
              >
                {p.months}m
              </button>
            );
          })}
        </div>
      </div>

      {/* Highlighted Monthly Kist Box */}
      <div className="surface-warm">
        <div className="row-between">
          <span className="text-sm fw-600 text-accent-ink">
            {t.monthlyKist}
          </span>
          <span className="font-mono-num price-xl">
            {formatRs(terms.kist)}
            <span className="text-xs text-muted fw-400"> / mo × {terms.months}</span>
          </span>
        </div>
        {terms.note && (
          <p className="text-xs fw-600 badge-text-primary mt-xs">{terms.note}</p>
        )}
        <div className="calc-metrics-grid">
          <div>
            {t.financed}: <strong className="font-mono-num">{formatRs(terms.financed)}</strong>
          </div>
          <div>
            {t.markup} ({terms.markupPercent}%):{' '}
            <strong className="font-mono-num">{formatRs(terms.markup)}</strong>
          </div>
          <div>
            {t.lastKist}: <strong className="font-mono-num">{formatRs(terms.lastKist)}</strong>
          </div>
        </div>
      </div>

      {/* Comparison table -> stacked label/value cards on phones (<640px) */}
      <div>
        <table className="responsive-table">
          <thead>
            <tr>
              <th>Plan</th>
              <th className="text-end">Advance</th>
              <th className="text-end">Monthly Kist</th>
              <th className="text-end">Last Kist</th>
              <th className="text-end">Grand Total</th>
            </tr>
          </thead>
          <tbody>
            {plans.map((p) => {
              let row: CalculatedTerms | null = null;
              try {
                row = calculateInstallment(
                  product.cashPrice,
                  advance,
                  p,
                  minPct,
                  product.minAdvance
                );
              } catch {
                row = null;
              }
              if (!row) return null;
              const isSelected = p.months === terms.months;
              return (
                <tr
                  key={p.months}
                  onClick={() => {
                    setSelectedMonths(p.months);
                    if (p.advanceMode !== 'fixed' && typeof p.advance === 'number') {
                      setAdvance(p.advance);
                    }
                  }}
                  className={`pointer ${isSelected ? 'is-selected' : ''}`.trim()}
                >
                  <td data-label="Plan">
                    <span>
                      <strong>{p.months} Months</strong>{' '}
                      <span className="text-muted">
                        ({row.markupPercent}%{p.mode === 'fixed' ? ' · Fixed' : ''})
                      </span>
                      {p.note && <span className="text-xs badge-text-primary"> · {p.note}</span>}
                    </span>
                  </td>
                  <td data-label="Advance" className="text-end font-mono-num">
                    {formatRs(row.advance)}
                    {p.advanceMode === 'fixed' ? ' (Locked)' : ''}
                  </td>
                  <td data-label="Monthly Kist" className="text-end font-mono-num">
                    {formatRs(row.kist)}
                  </td>
                  <td data-label="Last Kist" className="text-end font-mono-num">
                    {formatRs(row.lastKist)}
                  </td>
                  <td data-label="Grand Total" className="text-end font-mono-num">
                    {formatRs(row.grandTotal)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-muted prose-copy">{t.fixedNote}</p>

      <div className="calc-actions">
        <button
          type="button"
          onClick={() => onApply(terms)}
          className="btn btn-primary flex-1"
        >
          {t.applyBtn}
        </button>
        <button
          type="button"
          onClick={() => onCashOrder(product)}
          className="btn btn-outline-dark"
        >
          {t.cashOrderBtn}
        </button>
      </div>
    </div>
  );
};

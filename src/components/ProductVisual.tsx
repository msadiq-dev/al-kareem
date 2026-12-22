import React, { useEffect, useState } from 'react';
import { getPrimaryProductImage, optimizeImageUrl } from '../lib/installment';
import type { Product } from '../types/store';

interface ProductVisualProps {
  product: Pick<Product, 'name' | 'imageUrl' | 'images' | 'imageAlt' | 'illustrationKey' | 'brand'>;
  className?: string;
  forceFallback?: boolean;
}

export const ProductVisual: React.FC<ProductVisualProps> = ({
  product,
  className = '',
  forceFallback = false,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const primary = getPrimaryProductImage(product);
  const resolvedUrl = !forceFallback && primary?.url ? optimizeImageUrl(primary.url, 900) : '';

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl]);

  if (resolvedUrl && !imgFailed) {
    return (
      <div className={`product-visual product-visual--photo ${className}`.trim()}>
        <img
          src={resolvedUrl}
          alt={primary?.alt || product.imageAlt || product.name}
          width={600}
          height={450}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
        />
      </div>
    );
  }

  return (
    <div
      className={`product-visual product-visual--fallback ${className}`.trim()}
      aria-label={product.imageAlt || product.name}
    >
      {product.illustrationKey === 'cooler' && (
        <svg viewBox="0 0 120 110" className="product-svg" fill="none" stroke="currentColor" strokeWidth="2.2">
          <rect x="26" y="12" width="68" height="82" rx="8" fill="#FFFFFF" stroke="#0B6E4F" />
          <circle cx="60" cy="45" r="21" stroke="#12332B" strokeDasharray="4 3" />
          <circle cx="60" cy="45" r="7" fill="#F2A900" stroke="#12332B" />
          <path d="M60 24v14M60 52v14M39 45h14M67 45h14" stroke="#0B6E4F" />
          <line x1="36" y1="78" x2="84" y2="78" stroke="#0B6E4F" />
          <line x1="36" y1="84" x2="84" y2="84" stroke="#0B6E4F" />
          <circle cx="38" cy="99" r="3" fill="#12332B" />
          <circle cx="82" cy="99" r="3" fill="#12332B" />
        </svg>
      )}
      {product.illustrationKey === 'fan' && (
        <svg viewBox="0 0 120 110" className="product-svg" fill="none" stroke="currentColor" strokeWidth="2.2">
          <line x1="60" y1="8" x2="60" y2="38" stroke="#12332B" strokeWidth="3" />
          <circle cx="60" cy="48" r="11" fill="#FFFFFF" stroke="#0B6E4F" strokeWidth="2.5" />
          <circle cx="60" cy="48" r="4" fill="#F2A900" stroke="none" />
          <path d="M49 48 C26 42, 16 49, 22 57 C28 63, 44 57, 49 52" fill="#FFFFFF" stroke="#0B6E4F" />
          <path d="M71 48 C94 42, 104 49, 98 57 C92 63, 76 57, 71 52" fill="#FFFFFF" stroke="#0B6E4F" />
          <path d="M57 58 C50 80, 56 92, 63 90 C68 88, 66 70, 62 59" fill="#FFFFFF" stroke="#0B6E4F" />
        </svg>
      )}
      {product.illustrationKey === 'washer' && (
        <svg viewBox="0 0 120 110" className="product-svg" fill="none" stroke="currentColor" strokeWidth="2.2">
          <rect x="28" y="14" width="64" height="82" rx="7" fill="#FFFFFF" stroke="#0B6E4F" />
          <line x1="28" y1="30" x2="92" y2="30" stroke="#0B6E4F" />
          <circle cx="40" cy="22" r="3" fill="#F2A900" stroke="none" />
          <rect x="52" y="19" width="28" height="6" rx="2" fill="#EBF5F0" stroke="#0B6E4F" strokeWidth="1.5" />
          <circle cx="60" cy="60" r="19" fill="#F7F9F8" stroke="#12332B" />
          <circle cx="60" cy="60" r="12" stroke="#0B6E4F" strokeDasharray="3 3" />
        </svg>
      )}
      {!['cooler', 'fan', 'washer'].includes(product.illustrationKey) && (
        <svg viewBox="0 0 120 110" className="product-svg" fill="none" stroke="currentColor" strokeWidth="2.2">
          <rect x="20" y="20" width="80" height="58" rx="6" fill="#FFFFFF" stroke="#0B6E4F" />
          <path d="M46 78l-6 14h40l-6-14" stroke="#12332B" />
          <circle cx="60" cy="49" r="12" fill="#EBF5F0" stroke="#0B6E4F" />
        </svg>
      )}
      <span className="text-xs text-muted mt-sm fw-600">
        {product.brand}
      </span>
    </div>
  );
};

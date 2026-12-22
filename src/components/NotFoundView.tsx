import React from 'react';
import { Calculator, Home, Search } from 'lucide-react';

interface NotFoundViewProps {
  onGoShop: () => void;
  onGoCalculator: () => void;
  onGoSupport: () => void;
}

export const NotFoundView: React.FC<NotFoundViewProps> = ({
  onGoShop,
  onGoCalculator,
  onGoSupport,
}) => {
  return (
    <section className="container page-section">
      <div className="error-page card stack-md text-center">
        <p className="eyebrow">404 · Page Not Found</p>
        <h1 className="page-title">This page could not be found</h1>
        <p className="text-sm text-muted prose-copy">
          The product or page link may have moved or been updated. Use one of the helpful links below to continue browsing AL-Sadie.
        </p>
        <div className="row-wrap error-page-actions">
          <button type="button" onClick={onGoShop} className="btn btn-primary">
            <Home size={16} />
            <span>Browse Shop Catalogue</span>
          </button>
          <button type="button" onClick={onGoCalculator} className="btn btn-outline-primary">
            <Calculator size={16} />
            <span>Open Kist Calculator</span>
          </button>
          <button type="button" onClick={onGoSupport} className="btn btn-outline">
            <Search size={16} />
            <span>Contact &amp; FAQ</span>
          </button>
        </div>
      </div>
    </section>
  );
};

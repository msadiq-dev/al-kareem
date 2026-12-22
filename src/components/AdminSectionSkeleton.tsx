import React from 'react';

interface AdminSectionSkeletonProps {
  label?: string;
  showKpis?: boolean;
  rows?: number;
}

export function AdminSectionSkeleton({
  label = 'Loading admin page',
  showKpis = false,
  rows = 5,
}: AdminSectionSkeletonProps) {
  return (
    <div className="stack-md" role="status" aria-busy="true" aria-label={label}>
      <div className="stack-xs">
        <div className="skeleton skeleton-title" />
        <div className="skeleton admin-skeleton-sub" />
      </div>

      {showKpis && (
        <div className="admin-skeleton-kpi-grid">
          <div className="skeleton admin-skeleton-kpi" />
          <div className="skeleton admin-skeleton-kpi" />
          <div className="skeleton admin-skeleton-kpi" />
          <div className="skeleton admin-skeleton-kpi" />
        </div>
      )}

      <div className="skeleton admin-skeleton-toolbar" />

      <div className="card stack-sm">
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="skeleton admin-skeleton-row" />
        ))}
      </div>
    </div>
  );
}

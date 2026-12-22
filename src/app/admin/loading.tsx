export default function AdminLoading() {
  return (
    <div className="admin-layout" role="status" aria-busy="true" aria-label="Loading Admin Console">
      <div className="admin-topbar">
        <div className="skeleton skeleton-topbar-brand" />
        <div className="skeleton skeleton-topbar-badge" />
      </div>
      <div className="admin-body">
        <aside className="admin-skeleton-sidebar" aria-hidden="true">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="skeleton admin-skeleton-nav-item" />
          ))}
        </aside>
        <div className="admin-content-area stack-md">
          <div className="stack-xs">
            <div className="skeleton skeleton-title" />
            <div className="skeleton admin-skeleton-sub" />
          </div>
          <div className="admin-skeleton-kpi-grid">
            <div className="skeleton admin-skeleton-kpi" />
            <div className="skeleton admin-skeleton-kpi" />
            <div className="skeleton admin-skeleton-kpi" />
            <div className="skeleton admin-skeleton-kpi" />
          </div>
          <div className="skeleton skeleton-block-md" />
        </div>
      </div>
    </div>
  );
}

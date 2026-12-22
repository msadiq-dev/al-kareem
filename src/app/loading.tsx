export default function Loading() {
  return (
    <div className="app-shell">
      <div className="site-header">
        <div className="container navbar-inner">
          <div className="skeleton skeleton-brand" />
          <div className="skeleton skeleton-btn" />
        </div>
      </div>
      <main className="app-main">
        <section className="container page-section stack-md">
          <div className="skeleton skeleton-hero" />
          <div className="product-grid">
            <div className="skeleton skeleton-card skeleton-card-box" />
            <div className="skeleton skeleton-card skeleton-card-box" />
            <div className="skeleton skeleton-card skeleton-card-box" />
          </div>
        </section>
      </main>
    </div>
  );
}

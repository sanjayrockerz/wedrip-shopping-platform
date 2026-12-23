export default function Loading() {
  return <main className="route-loading" aria-busy="true" aria-label="Loading products">
    <header className="route-loading-header"><span className="route-loading-mark">WE<span>O</span>DRIP</span><span>SHOP / OBJECTS</span></header>
    <section className="route-loading-content"><p className="eyebrow">THE WEDRIP COLLECTION</p><div className="route-loading-heading" /><div className="route-loading-grid" aria-hidden="true">{[0, 1, 2, 3].map((item) => <div className="route-loading-card" key={item}><div /><span /><i /></div>)}</div></section>
  </main>;
}

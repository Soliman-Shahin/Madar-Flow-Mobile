/**
 * The phone's text size is applied by its web view to every font size on the page (px, rem and vw alike),
 * so a CSS cap on a size does not hold under a large setting. This measures how much the text is enlarged
 * and publishes it, so the few places that must stay inside their box (the big balance, the tab names)
 * can take it back out.
 */

/** How much of the enlargement the big balance keeps: none, it is already display-size text and must stay on its card. */
const KEPT = 1;

/** Pure: the two numbers published for a measured ratio (never below 1: a smaller text size needs no help). */
export function textZoomVars(ratio: number): { zoom: number; excess: number } {
  const zoom = Number.isFinite(ratio) && ratio > 1 ? ratio : 1;
  return { zoom: Math.round(zoom * 100) / 100, excess: Math.round(Math.max(1, zoom / KEPT) * 100) / 100 };
}

/** The enlargement the web view applies to text: a probe whose line height is its font size. */
export function measureTextZoom(doc: Document = document): number {
  const probe = doc.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;font-size:100px;line-height:1;font-family:sans-serif;white-space:nowrap;';
  probe.textContent = 'A';
  doc.body.appendChild(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return height / 100;
}

/** Publishes `--mf-text-zoom` and `--mf-text-zoom-excess` on the page. */
export function applyTextZoom(doc: Document = document): void {
  const { zoom, excess } = textZoomVars(measureTextZoom(doc));
  doc.documentElement.style.setProperty('--mf-text-zoom', String(zoom));
  doc.documentElement.style.setProperty('--mf-text-zoom-excess', String(excess));
}

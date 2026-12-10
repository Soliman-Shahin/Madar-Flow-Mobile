/** Pure text helpers for the on-device PaddleOCR reader. */

export interface PaddleBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Vertical centre of the tight text area (the box itself is padded). */
  cy?: number;
  text: string;
  score: number;
}

/** PaddleOCR keeps Arabic in visual order; this restores the reading order. */
export function reverseArabicRuns(pred: string): string {
  const parts: string[] = [];
  let cur = '';
  for (const c of pred) {
    if (!/[a-zA-Z0-9 :*./%+-]/.test(c)) {
      if (cur) {
        parts.push(cur);
        cur = '';
      }
      parts.push(c);
    } else {
      cur += c;
    }
  }
  if (cur) parts.push(cur);
  return parts.reverse().join('');
}

/** Greedy CTC decode: index 0 is blank, the last class is the space. */
export function ctcDecode(
  logits: Float32Array,
  steps: number,
  classes: number,
  dict: string[]
): { text: string; score: number } {
  let prev = -1;
  let out = '';
  let sum = 0;
  let n = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0;
    let bv = -Infinity;
    const o = t * classes;
    for (let c = 0; c < classes; c++) {
      const v = logits[o + c];
      if (v > bv) {
        bv = v;
        best = c;
      }
    }
    if (best !== 0 && best !== prev) {
      out += dict[best] ?? '';
      sum += bv;
      n++;
    }
    prev = best;
  }
  return { text: out, score: n ? sum / n : 0 };
}

const NUMERIC = /^[\s\d.,\-–+×xX٠-٩]*\d[\s\d.,\-–+×xX٠-٩]*$/;
/** A number box, possibly with a currency tag: "245.00", "EGP 245.00", "SR.500.00". */
const NUMERIC_CUR =
  /^(?:[A-Za-z]{1,3}[.\s]*)?[\d٠-٩][\d٠-٩\s.,\-–+×xX]*(?:[,.\s]*[A-Za-z]{2,3}\.?)?$/;

interface Row {
  boxes: PaddleBox[];
  /** line through the row: y = a + slope * x */
  a: number;
  slope: number;
}

const midX = (b: PaddleBox) => (b.x0 + b.x1) / 2;
const cyOf = (b: PaddleBox, rowH: number) =>
  b.cy ?? b.y0 + Math.min(b.y1 - b.y0, rowH) / 2;

/** Joins boxes into text lines. A photo is rarely level: the name column on
 * one side can sit tens of pixels lower than the price columns on the other.
 * Rows are anchored on the number boxes (columns close to each other), their
 * tilt is estimated, and the other boxes join the row whose line they are
 * nearest to. */
export function boxesToText(boxes: PaddleBox[]): string {
  const items = boxes.filter((b) => b.text.trim());
  if (!items.length) return '';
  const rowH =
    median(items.map((b) => (b.cy !== undefined ? 0 : b.y1 - b.y0)).filter((h) => h > 0)) ||
    median(items.map((b) => b.y1 - b.y0)) ||
    20;
  const heightOf = median(items.map((b) => b.y1 - b.y0)) || rowH;
  const cy = (b: PaddleBox) => cyOf(b, heightOf);
  const tol = heightOf * 0.6;

  const nums = items
    .filter((b) => NUMERIC.test(b.text.trim()))
    .sort((a, b) => cy(a) - cy(b));
  const others = items.filter((b) => !NUMERIC.test(b.text.trim()));

  const rows: Row[] = [];
  const fit = (r: Row, prior: number) => {
    const xs = r.boxes.map(midX);
    const ys = r.boxes.map(cy);
    const mx = xs.reduce((a, v) => a + v, 0) / xs.length;
    const my = ys.reduce((a, v) => a + v, 0) / ys.length;
    const sxx = xs.reduce((a, v) => a + (v - mx) ** 2, 0);
    const sxy = xs.reduce((a, v, k) => a + (v - mx) * (ys[k] - my), 0);
    r.slope = sxx > 100 * 100 ? Math.max(-0.12, Math.min(0.12, sxy / sxx)) : prior;
    r.a = my - r.slope * mx;
  };
  for (const b of nums) {
    const last = rows[rows.length - 1];
    if (last) {
      const x = midX(b);
      if (Math.abs(cy(b) - (last.a + last.slope * x)) <= tol) {
        last.boxes.push(b);
        fit(last, last.slope);
        continue;
      }
    }
    const r: Row = { boxes: [b], a: cy(b), slope: 0 };
    rows.push(r);
  }
  // rows with one box borrow the typical tilt of their neighbours
  const slopes = rows.filter((r) => r.boxes.length > 1).map((r) => r.slope);
  const prior = median(slopes);
  for (const r of rows) if (r.boxes.length === 1) { r.slope = prior; r.a = cy(r.boxes[0]) - prior * midX(r.boxes[0]); }

  const lineAt = (r: Row, x: number) => r.a + r.slope * x;
  const leftover: PaddleBox[] = [];
  for (const b of others.sort((a, c) => cy(a) - cy(c))) {
    let best: Row | undefined;
    let bd = Infinity;
    for (const r of rows) {
      const d = Math.abs(cy(b) - lineAt(r, midX(b)));
      if (d < bd) { bd = d; best = r; }
    }
    if (best && bd <= heightOf * 0.75) best.boxes.push(b);
    else leftover.push(b);
  }
  // boxes with no number row (headings, footers) are grouped by height
  for (const b of leftover) {
    const near = rows.find(
      (r) => r.boxes.every((x) => !NUMERIC.test(x.text.trim())) &&
        Math.abs(cy(b) - lineAt(r, midX(b))) <= tol
    );
    if (near) near.boxes.push(b);
    else rows.push({ boxes: [b], a: cy(b), slope: 0 });
  }

  const key = (r: Row) => lineAt(r, 0) + r.slope * 0;
  rows.sort((a, c) => {
    const x = (a.boxes.concat(c.boxes).reduce((s, b) => s + midX(b), 0)) / (a.boxes.length + c.boxes.length);
    return lineAt(a, x) - lineAt(c, x) || key(a) - key(c);
  });

  const charW =
    median(items.map((b) => (b.x1 - b.x0) / Math.max(1, b.text.length))) || 10;
  const arabic = items.reduce((n, b) => n + (b.text.match(/[؀-ۿ]/g) ?? []).length, 0);
  const latin = items.reduce((n, b) => n + (b.text.match(/[A-Za-z]/g) ?? []).length, 0);
  const rtl = arabic >= latin;
  return rows
    .map((r) => {
      // A table row reads "name  then its numbers" whatever the receipt's
      // direction: the text boxes come first, then the number columns in the
      // order of the receipt (right to left for Arabic ones).
      const isNum = (b: PaddleBox) => NUMERIC_CUR.test(b.text.trim());
      const text = r.boxes.filter((b) => !isNum(b));
      const nums = r.boxes.filter(isNum);
      // "label value   label value" on one row (two framed boxes side by side):
      // keep each value next to its label, in plain reading order
      const lo = Math.min(...text.map(midX));
      const hi = Math.max(...text.map(midX));
      const interleaved =
        text.length > 1 && nums.some((n) => midX(n) > lo && midX(n) < hi);
      if (interleaved) {
        const all = [...r.boxes].sort((a, b) => (rtl ? midX(b) - midX(a) : midX(a) - midX(b)));
        return all.map((b) => b.text).join('    ');
      }
      const textRtl = text.some((b) => /[؀-ۿ]/.test(b.text));
      // by centre: a box's edge moves with its padding, its centre does not
      text.sort((a, b) => (textRtl ? midX(b) - midX(a) : midX(a) - midX(b)));
      nums.sort((a, b) => (rtl ? midX(b) - midX(a) : midX(a) - midX(b)));
      let line = '';
      let prev: PaddleBox | undefined;
      for (const b of [...text, ...nums]) {
        let gap = 1;
        if (prev) {
          const d = textRtl && text.includes(b) ? prev.x0 - b.x1 : b.x0 - prev.x1;
          gap = Math.max(1, Math.round(Math.abs(d) / charW));
        }
        line += (line ? ' '.repeat(Math.min(gap, 12)) : '') + b.text;
        prev = b;
      }
      return line;
    })
    .join('\n');
}

function median(a: number[]): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}


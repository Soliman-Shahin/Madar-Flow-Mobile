import { PaddleBox, boxesToText, ctcDecode, reverseArabicRuns } from './paddle-text';

const box = (
  text: string,
  x0: number,
  x1: number,
  cy: number,
  h = 40
): PaddleBox => ({ text, x0, x1, y0: cy - h / 2, y1: cy + h / 2, cy, score: 1 });

describe('paddle-text', () => {
  it('reverses Arabic runs but keeps digits and latin in order', () => {
    expect(reverseArabicRuns('ba')).toBe('ba');
    expect(reverseArabicRuns('Total 12.50')).toBe('Total 12.50');
    expect(reverseArabicRuns('ملل')).toBe('للم');
  });

  it('decodes CTC output skipping blanks and repeats', () => {
    const dict = ['', 'a', 'b', ' '];
    // steps: a a blank b b -> "ab"
    const l = new Float32Array([
      0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0,
    ]);
    expect(ctcDecode(l, 5, 4, dict).text).toBe('ab');
  });

  it('puts the name before the numbers (right to left) in one row', () => {
    const text = boxesToText([
      box('20.00', 20, 180, 100),
      box('1', 250, 400, 100),
      box('لبن', 600, 1100, 100),
    ]);
    expect(text.indexOf('لبن')).toBeLessThan(text.indexOf('20.00'));
    expect(text.includes('\n')).toBeFalse();
  });

  it('keeps a name with its numbers when the photo is tilted', () => {
    const rows = boxesToText([
      box('10.00', 20, 180, 100),
      box('15.00', 20, 180, 170),
      box('شاي', 600, 1100, 128, 70),
      box('سكر', 600, 1100, 198, 70),
    ]).split('\n');
    expect(rows.length).toBe(2);
    expect(rows[0]).toContain('شاي');
    expect(rows[0]).toContain('10.00');
    expect(rows[1]).toContain('سكر');
  });

  it('keeps each value next to its label when two framed boxes share a row', () => {
    // right to left: "before discount  2084.00" then "required  1771.40"
    const text = boxesToText([
      box('قبل الخصم', 900, 1100, 100),
      box('2084.00', 700, 880, 100),
      box('المطلوب بعد الخصم', 400, 640, 100),
      box('1771.40', 100, 300, 100),
    ]);
    expect(text).toBe('قبل الخصم    2084.00    المطلوب بعد الخصم    1771.40');
  });
});

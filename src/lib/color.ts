/** text colour (near-black or white) that reads best on a given background colour */
export function inkFor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const r = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(hex);
  if (!m && !r) return '#0a0a0a';
  const n = m ? parseInt(m[1], 16) : (+r![1] << 16) | (+r![2] << 8) | +r![3];
  const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  // contrast against black vs white — pick the larger
  return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? '#0a0a0a' : '#ffffff';
}

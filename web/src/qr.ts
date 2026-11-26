import qrcode from "qrcode-generator";

/** A QR code as an SVG string: dark modules in `currentColor` on a white square, so the holder sets a dark
 *  `color` and it still scans in dark mode. One module per user unit, `margin` modules of quiet zone. Shared by the web app and the HA card. */
export function qrSvg(text: string, { margin = 2 }: { margin?: number } = {}): string {
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  const full = n + 2 * margin;
  let d = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.isDark(r, c)) continue;
      let run = 1;
      while (c + run < n && qr.isDark(r, c + run)) run++;
      d += `M${c + margin} ${r + margin}h${run}v1h-${run}z`;
      c += run - 1;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges" role="img">`
    + `<rect width="${full}" height="${full}" fill="#fff"/><path fill="currentColor" d="${d}"/></svg>`;
}

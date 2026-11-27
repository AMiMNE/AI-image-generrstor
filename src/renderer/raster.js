import { Resvg } from '@resvg/resvg-js';

export function svgToPng(svg, widthPx, scale = 2) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: Math.round(widthPx * scale) },
    background: 'rgba(0,0,0,0)',
  });
  return resvg.render().asPng();
}

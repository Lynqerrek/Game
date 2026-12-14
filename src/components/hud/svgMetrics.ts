export interface SvgMetrics {
  viewW: number;
  viewH: number;
  centerX: number;
  centerY: number;
  bottomY: number;
}

export interface Alignment {
  standOriginX: number;
  standOriginY: number;
  crouchOriginX: number;
  crouchOriginY: number;
  crouchOffsetX: number;
  crouchOffsetY: number;
  fallOriginX: number;
  fallOriginY: number;
  fallOffsetX: number;
  fallOffsetY: number;
}

export const DEFAULT_ALIGNMENT: Alignment = {
  standOriginX: 50,
  standOriginY: 99.8,
  crouchOriginX: 50,
  crouchOriginY: 90.4,
  crouchOffsetX: 0,
  crouchOffsetY: 9.4,
  fallOriginX: 51.3,
  fallOriginY: 84.2,
  fallOffsetX: 6.6,
  fallOffsetY: 15.6,
};

const svgMetricsCache = new Map<string, Promise<SvgMetrics | null>>();

export function measureSvgFromFile(url: string): Promise<SvgMetrics | null> {
  const cached = svgMetricsCache.get(url);
  if (cached) return cached;

  const task = (async (): Promise<SvgMetrics | null> => {
    try {
      const res = await fetch(url);
      const text = await res.text();
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
      const svg = doc.querySelector('svg');
      if (!svg) return null;

      const vbAttr = svg.getAttribute('viewBox');
      const vbNums = vbAttr ? vbAttr.trim().split(/[\s,]+/).map(Number) : [0, 0, 256, 512];
      const viewW = vbNums[2] || 256;
      const viewH = vbNums[3] || 512;

      const host = document.createElement('div');
      host.style.cssText =
        'position:fixed;left:-99999px;top:-99999px;width:256px;height:512px;visibility:hidden;pointer-events:none;';
      const clone = document.importNode(svg, true);
      host.appendChild(clone);
      document.body.appendChild(host);

      const graphic = clone.querySelector('path, g, rect, circle, polygon') as SVGGraphicsElement | null;
      const bbox = graphic?.getBBox();
      document.body.removeChild(host);

      if (!bbox || bbox.height <= 0) return null;
      return {
        viewW,
        viewH,
        centerX: bbox.x + bbox.width * 0.5,
        centerY: bbox.y + bbox.height * 0.5,
        bottomY: bbox.y + bbox.height,
      };
    } catch {
      return null;
    }
  })();

  svgMetricsCache.set(url, task);
  return task;
}

export interface Geometry {
  coordinateSpace: 'viewport-css-pixels';
  scroll: { x: number; y: number };
  scanned: number;
  truncated: boolean;
  elements: Array<{
    tag: string;
    id: string | null;
    testId: string | null;
    role: string | null;
    path: string;
    rect: { x: number; y: number; width: number; height: number };
    intersectsViewport: boolean;
  }>;
}
export const geometryLimits = { elements: 2000, scanned: 10000, depth: 64, attributeLength: 256 } as const;

// Runs inside the browser. Only the top-level light DOM is traversed.
export function collectGeometry(limits: typeof geometryLimits): Geometry {
  const elements: Geometry['elements'] = [];
  let scanned = 0;
  let truncated = false;
  const attr = (el: Element, name: string) => el.getAttribute(name)?.slice(0, limits.attributeLength) ?? null;
  const root = document.documentElement;
  function visit(el: Element, path: string, depth: number) {
    if (scanned >= limits.scanned || elements.length >= limits.elements) {
      truncated = true;
      return;
    }
    scanned++;
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    if (rect.width > 0 && rect.height > 0 && style.visibility === 'visible' && style.display !== 'none' && Number(style.opacity) !== 0) {
      elements.push({
        tag: el.localName, id: attr(el, 'id'), testId: attr(el, 'data-testid'), role: attr(el, 'role'), path,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        intersectsViewport: rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth && rect.top < innerHeight
      });
    }
    if (depth >= limits.depth) {
      if (el.firstElementChild) truncated = true;
      return;
    }
    let index = 0;
    for (let child = el.firstElementChild; child; child = child.nextElementSibling) {
      if (scanned >= limits.scanned || elements.length >= limits.elements) { truncated = true; break; }
      visit(child, path + ' > :nth-child(' + (++index) + ')', depth + 1);
    }
  }
  if (root) visit(root, 'html', 0);
  return { coordinateSpace: 'viewport-css-pixels', scroll: { x: scrollX, y: scrollY }, scanned, truncated, elements };
}

import { OPS } from "pdfjs-dist";
import type { OperationsFilter } from "pdfjs-dist/types/src/display/api";

export type Bounds = [left: number, top: number, right: number, bottom: number];
type BBoxes = {
  isEmpty(index: number): boolean;
  minX(index: number): number;
  minY(index: number): number;
  maxX(index: number): number;
  maxY(index: number): number;
};
type Region = { bounds: Bounds; diagram: boolean };

const paintedPaths = new Set([
  OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke,
  OPS.closeFillStroke, OPS.closeEOFillStroke,
]);
const figureImages = new Set([
  OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintInlineImageXObjectGroup,
  OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup,
  OPS.paintImageMaskXObjectRepeat,
]);

function union(a: Bounds, b: Bounds): Bounds {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

function near(a: Bounds, b: Bounds, gap: number) {
  return a[0] <= b[2] + gap && b[0] <= a[2] + gap && a[1] <= b[3] + gap && b[1] <= a[3] + gap;
}

export function trackPdfFigures() {
  const marked: { figure?: number; artifact?: boolean }[] = [];
  const drawings: { index: number; figure?: number; diagram: boolean }[] = [];
  let lastIndex = -1;
  const filter: OperationsFilter = (index, { fnArray, argsArray }) => {
    if (index <= lastIndex) return true;
    lastIndex = index;
    const operation = fnArray[index];
    if (operation === OPS.beginMarkedContent || operation === OPS.beginMarkedContentProps) {
      const tag = argsArray[index]?.[0];
      const parent = marked.at(-1);
      marked.push({ figure: parent?.figure ?? (tag === "Figure" ? index : undefined),
        artifact: parent?.artifact || tag === "Artifact" });
    } else if (operation === OPS.endMarkedContent) {
      marked.pop();
    } else {
      const { figure, artifact } = marked.at(-1) ?? {};
      const diagram = operation === OPS.shadingFill ||
        (operation === OPS.constructPath && paintedPaths.has(argsArray[index]?.[0]));
      if (!artifact && (diagram || (figure !== undefined && (operation === OPS.showText || figureImages.has(operation))))) {
        drawings.push({ index, figure, diagram });
      }
    }
    return true;
  };

  function regions(boxes: BBoxes | null, width: number, height: number, scale: number, hasText: boolean) {
    const tagged = new Map<number, Region>();
    const clusters: Bounds[] = [];
    const gap = 12 * scale;
    // shortcut: Nearby untagged paths can merge, use figure tags for exact boundaries.
    for (const { index, figure, diagram } of drawings) {
      if (!boxes || boxes.isEmpty(index)) continue;
      let bounds: Bounds = [boxes.minX(index) * width, boxes.minY(index) * height,
        boxes.maxX(index) * width, boxes.maxY(index) * height];
      if (figure !== undefined) {
        const previous = tagged.get(figure);
        tagged.set(figure, { bounds: previous ? union(previous.bounds, bounds) : bounds,
          diagram: diagram || Boolean(previous?.diagram) });
        continue;
      }
      if (hasText && bounds[2] - bounds[0] > width * .9 && bounds[3] - bounds[1] > height * .9) continue;
      for (let i = 0; i < clusters.length;) {
        if (near(bounds, clusters[i], gap)) {
          bounds = union(bounds, clusters[i]);
          clusters.splice(i, 1);
          i = 0;
        } else i++;
      }
      if (clusters.length < 128) clusters.push(bounds);
    }
    const explicit = [...tagged.values()];
    return [...explicit, ...clusters.filter(bounds => bounds[2] - bounds[0] >= 16 * scale &&
      bounds[3] - bounds[1] >= 16 * scale && !explicit.some(region => near(bounds, region.bounds, 0)))
      .map(bounds => ({ bounds, diagram: true }))];
  }
  return { filter, regions };
}

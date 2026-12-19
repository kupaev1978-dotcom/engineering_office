export type GeometryKind =
  | 'point'
  | 'segment'
  | 'rectangle'
  | 'triangle'
  | 'trapezoid'
  | 'circle'
  | 'polygon'
  | 'opening-subtraction'
  | 'rectangular-prism'
  | 'cylinder'
  | 'section-prismoid';

export interface Point2D { x: number; y: number; }

export type GeometryParameters =
 | { kind: 'point'; point: Point2D }
 | { kind: 'segment'; start: Point2D; end: Point2D }
 | { kind: 'rectangle'; width: number; height: number }
 | { kind: 'triangle'; sideA: number; sideB: number; sideC: number }
 | { kind: 'trapezoid'; baseA: number; baseB: number; height: number }
 | { kind: 'circle'; radius: number }
 | { kind: 'polygon'; points: Point2D[] }
 | { kind: 'opening-subtraction'; outerAreaM2: number; openingAreaM2: number; openingCount: number }
 | { kind: 'rectangular-prism'; width: number; height: number; depth: number }
 | { kind: 'cylinder'; radius: number; height: number }
 | { kind: 'section-prismoid'; area1M2: number; area2M2: number; lengthM: number };

export interface GeometryMetrics { lengthM?: number; perimeterM?: number; areaM2?: number; volumeM3?: number; }
export interface GeometryModel {
 id: string; projectId: string; elementId: string | null; name: string; kind: GeometryKind;
 parameters: GeometryParameters; unitId: 'm'; metrics: GeometryMetrics; revision: number;
 createdAt: string; updatedAt: string;
}
export interface GeometryRevision { id: string; modelId: string; revision: number; snapshot: GeometryModel; createdAt: string; }

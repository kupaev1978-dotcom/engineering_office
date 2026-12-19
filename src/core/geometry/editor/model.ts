export interface Coordinate2D { x: number; y: number; }
export interface DrawingLayer { id: string; name: string; color: string; visible: boolean; locked: boolean; order: number; }
export type DrawingEntity =
 | { id: string; kind: 'point'; name: string; position: Coordinate2D; layerId?: string }
 | { id: string; kind: 'segment'; name: string; start: Coordinate2D; end: Coordinate2D; layerId?: string }
 | { id: string; kind: 'dimension'; name: string; start: Coordinate2D; end: Coordinate2D; offset: number; layerId?: string }
 | { id: string; kind: 'polyline'; name: string; points: Coordinate2D[]; closed: boolean; layerId?: string };
export interface Drawing2D { id: string; projectId: string; elementId?: string | null; name: string; unit: 'm'; entities: DrawingEntity[]; layers?: DrawingLayer[]; revision: number; createdAt: string; updatedAt: string; }
export interface DrawingRevision { id: string; drawingId: string; revision: number; snapshot: Drawing2D; createdAt: string; }

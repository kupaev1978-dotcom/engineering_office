import type { Coordinate2D } from '../editor/model';

/** A closed ring. The first point is not repeated at the end. */
export interface SectionRing { points: Coordinate2D[]; }
/** One material region: one outer boundary minus zero or more holes. */
export interface SectionRegion { outer: SectionRing; holes: SectionRing[]; }
export interface SectionGeometry { regions: SectionRegion[]; }
export interface SectionMetrics {
  areaM2: number;
  perimeterM: number;
  centroid: Coordinate2D;
  componentCount: number;
  holeCount: number;
  /** First moments about global axes, useful for downstream calculations. */
  firstMomentXM3: number;
  firstMomentYM3: number;
}
export interface SectionModel {
  id: string; projectId: string; elementId?: string | null; name: string; geometry: SectionGeometry;
  metrics: SectionMetrics; revision: number; createdAt: string; updatedAt: string;
}
export interface SectionRevision {
  id: string; sectionId: string; revision: number; snapshot: SectionModel; createdAt: string;
}

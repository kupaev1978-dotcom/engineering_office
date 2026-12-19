export type StructuralSupportKind = 'fixed' | 'pinned' | 'roller-x' | 'roller-y' | 'custom';
export interface StructuralNode { id: string; modelId: string; name: string; x: number; y: number; z: number; createdAt: string; updatedAt: string; }
export interface StructuralMember { id: string; modelId: string; name: string; startNodeId: string; endNodeId: string; kind: 'bar' | 'beam'; materialName: string; elasticModulusMPa: number; areaMm2: number; inertiaMm4: number | null; startHinge?: boolean; endHinge?: boolean; createdAt: string; updatedAt: string; }
export interface StructuralSupport {
  id: string;
  modelId: string;
  nodeId: string;
  kind: StructuralSupportKind;
  ux: boolean;
  uy: boolean;
  uz: boolean;
  rx: boolean;
  ry: boolean;
  rz: boolean;
  /** Упругая линейная жёсткость опоры по X, кН/м (при ux=false). */
  springKxKNPerM?: number | null;
  /** Упругая линейная жёсткость опоры по Y, кН/м (при uy=false). */
  springKyKNPerM?: number | null;
  /** Упругая вращательная жёсткость опоры по Rz, кН·м/рад (при rz=false). */
  springRzKNMPerRad?: number | null;
  /** Признак бесконечно жёсткой заделки узла по повороту Rz (связь с жёстким элементом, не входящим в модель). */
  rigidRz?: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface StructuralModel { id: string; projectId: string; name: string; description: string; nodes: StructuralNode[]; members: StructuralMember[]; supports: StructuralSupport[]; createdAt: string; updatedAt: string; revision: number; }
export interface StructuralModelRevision { id: string; modelId: string; revision: number; snapshot: StructuralModel; createdAt: string; }

import type { LoadAction, LoadCase } from '../loads/model';
import type { LoadCombination } from '../loads/combinationModel';
import { getCombinationFactor, validateLoadCombination } from '../loads/combinationOperations';
import type { StructuralLoadAssignment } from './loadAssignments';
import { solveLinearSystem } from './linearSystem';
import type { StructuralModel } from './model';
import { validateStructuralModel } from './operations';

export interface FrameNodeDisplacement2D {
  nodeId: string;
  uxMm: number;
  uyMm: number;
  rzRad: number;
}

export interface FrameSupportReaction2D {
  nodeId: string;
  rxKN: number;
  ryKN: number;
  mzKNM: number;
}

export interface FrameMemberSample2D {
  xM: number;
  axialKN: number;
  shearKN: number;
  momentKNM: number;
  localDeflectionMm: number;
}

export interface FrameMemberDiagram2D {
  memberId: string;
  lengthM: number;
  kind: 'bar' | 'beam';
  startHinge: boolean;
  endHinge: boolean;
  axialStartKN: number;
  axialEndKN: number;
  shearStartKN: number;
  shearEndKN: number;
  momentStartKNM: number;
  momentEndKNM: number;
  maxAbsAxialKN: number;
  maxAbsShearKN: number;
  maxAbsMomentKNM: number;
  maxAbsDeflectionMm: number;
  maxStressMPa: number;
  samples: FrameMemberSample2D[];
}

export interface FrameThermalLoad {
  /** If omitted, applies to all members in the model. */
  memberId?: string;
  /** Axial uniform temperature change ΔT (°C, positive = heating/expansion). */
  deltaTAxialC: number;
  /** Through-depth gradient ΔT_grad = T_bottom - T_top (°C). */
  deltaTGradientC?: number;
  /** Cross-section depth h (m), required when deltaTGradientC != 0. */
  sectionHeightM?: number;
  /** Thermal expansion coefficient α (1/°C), default 1.2e-5 for steel/concrete. */
  alphaPerC?: number;
}

export interface FrameMemberPointLoad {
  memberId: string;
  /** Distance from start node along member (0 <= xM <= L), m. */
  xM: number;
  /** Coordinate system: local member axes or global XY. */
  axis: 'local-x' | 'local-y' | 'global-x' | 'global-y';
  /** Signed force magnitude, kN. */
  forceKN: number;
}

export interface FrameAnalysis2DResult {
  modelId: string;
  modelRevision: number;
  loadSourceName: string;
  loadSourceRevision: number;
  displacements: FrameNodeDisplacement2D[];
  reactions: FrameSupportReaction2D[];
  memberDiagrams: FrameMemberDiagram2D[];
  equilibrium: {
    sumFxKN: number;
    sumFyKN: number;
    sumMzKNM: number;
    imbalanceNorm: number;
  };
  relativeResidual: number;
  warnings: string[];
  engineVersion: string;
}

export type FrameAnalysis2DOutcome =
  | { ok: true; result: FrameAnalysis2DResult }
  | { ok: false; errors: string[]; warnings: string[] };

export interface FrameEnvelopeMemberSample {
  xM: number;
  momentMaxKNM: number;
  momentMinKNM: number;
  shearMaxKN: number;
  shearMinKN: number;
  axialMaxKN: number;
  axialMinKN: number;
  maxAbsDeflectionMm: number;
}

export interface FrameEnvelopeMemberSummary {
  memberId: string;
  lengthM: number;
  maxMomentPosKNM: number;
  maxMomentPosComb: string;
  maxMomentNegKNM: number;
  maxMomentNegComb: string;
  maxAbsShearKN: number;
  maxAbsShearComb: string;
  maxTensionKN: number;
  maxCompressionKN: number;
  maxAbsDeflectionMm: number;
  maxAbsDeflectionComb: string;
  samples: FrameEnvelopeMemberSample[];
}

export interface FrameEnvelopeReactionSummary {
  nodeId: string;
  rxMinKN: number;
  rxMaxKN: number;
  ryMinKN: number;
  ryMaxKN: number;
  mzMinKNM: number;
  mzMaxKNM: number;
}

export interface FrameEnvelope2DResult {
  modelId: string;
  combinationNames: string[];
  members: FrameEnvelopeMemberSummary[];
  reactions: FrameEnvelopeReactionSummary[];
  maxDisplacementMm: number;
  maxDisplacementComb: string;
  warnings: string[];
}

export type FrameEnvelope2DOutcome =
  | { ok: true; result: FrameEnvelope2DResult }
  | { ok: false; errors: string[]; warnings: string[] };

const FRAME_ENGINE_VERSION = '2.7.5-frame2d-springs-rsu';

interface WeightedCase {
  loadCase: LoadCase;
  factor: number;
}

interface CondensationStep {
  relIdx: number;
  kRow: number[];
  fVal: number;
}

function condenseMemberHinges(
  kFull: number[][],
  fFull: number[],
  releaseIndices: number[],
): { kCond: number[][]; fCond: number[]; steps: CondensationStep[] } {
  const kCond = kFull.map(r => r.slice());
  const fCond = fFull.slice();
  const steps: CondensationStep[] = [];

  for (const rel of releaseIndices) {
    const krr = kCond[rel][rel];
    if (Math.abs(krr) <= 1e-12) continue;
    const kRow = kCond[rel].slice();
    const fVal = fCond[rel];
    steps.push({ relIdx: rel, kRow, fVal });

    for (let i = 0; i < 6; i += 1) {
      if (i === rel) continue;
      const ratio = kCond[i][rel] / krr;
      if (ratio === 0) continue;
      fCond[i] -= ratio * fVal;
      for (let j = 0; j < 6; j += 1) {
        if (j === rel) continue;
        kCond[i][j] -= ratio * kRow[j];
      }
    }
    for (let i = 0; i < 6; i += 1) {
      kCond[rel][i] = 0;
      kCond[i][rel] = 0;
    }
    fCond[rel] = 0;
  }

  return { kCond, fCond, steps };
}

function recoverReleasedLocalDofs(uLocalRaw: number[], steps: CondensationStep[]): number[] {
  const u = uLocalRaw.slice();
  // Recover in reverse condensation order
  for (let sIdx = steps.length - 1; sIdx >= 0; sIdx -= 1) {
    const { relIdx, kRow, fVal } = steps[sIdx];
    const krr = kRow[relIdx];
    if (Math.abs(krr) <= 1e-12) continue;
    let sum = 0;
    for (let j = 0; j < 6; j += 1) {
      if (j !== relIdx) sum += kRow[j] * u[j];
    }
    u[relIdx] = (fVal - sum) / krr;
  }
  return u;
}

function buildLoadVectorForWeightedCases(
  model: StructuralModel,
  weightedCases: WeightedCase[],
  actions: LoadAction[],
  assignments: StructuralLoadAssignment[],
): {
  ok: true;
  nodalLoadsKN: number[];
  memberDistributedGlobal: Map<string, { wxKNM: number; wyKNM: number }>;
  warnings: string[];
} | {
  ok: false;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const totalDofs = model.nodes.length * 3;
  const nodalLoadsKN = Array<number>(totalDofs).fill(0);
  const memberDistributedGlobal = new Map<string, { wxKNM: number; wyKNM: number }>();
  const nodeIndex = new Map(model.nodes.map((n, idx) => [n.id, idx]));
  const actionMap = new Map(actions.map(a => [a.id, a]));
  const memberMap = new Map(model.members.map(m => [m.id, m]));

  for (const { loadCase, factor } of weightedCases) {
    if (loadCase.projectId !== model.projectId) {
      errors.push(`Загружение «${loadCase.name}» принадлежит другому проекту.`);
      continue;
    }
    const relevant = assignments.filter(a => a.structuralModelId === model.id && a.loadCaseId === loadCase.id);
    if (relevant.length === 0) {
      warnings.push(`В загружении «${loadCase.name}» отсутствуют назначения на выбранную схему.`);
      continue;
    }

    for (const asg of relevant) {
      const act = actionMap.get(asg.loadActionId);
      if (!act || act.loadCaseId !== loadCase.id) {
        errors.push(`Назначение «${asg.sourceName}» ссылается на отсутствующее воздействие.`);
        continue;
      }
      if (asg.axis === 'z') {
        warnings.push(`Нагрузка «${asg.sourceName}» по оси Z игнорируется в плоской 2D раме.`);
        continue;
      }
      const signedVal = asg.sign * asg.value * factor;

      if (asg.targetKind === 'node') {
        if (asg.unit !== 'kN') {
          errors.push(`Узловая нагрузка «${asg.sourceName}» должна быть в кН.`);
          continue;
        }
        const idx = nodeIndex.get(asg.targetId);
        if (idx === undefined) {
          errors.push(`Назначение ссылается на отсутствующий узел «${asg.targetId}».`);
          continue;
        }
        nodalLoadsKN[idx * 3 + (asg.axis === 'x' ? 0 : 1)] += signedVal;
      } else {
        if (asg.unit !== 'kN/m') {
          errors.push(`Распределённая нагрузка «${asg.sourceName}» должна быть в кН/м.`);
          continue;
        }
        if (!memberMap.has(asg.targetId)) {
          errors.push(`Назначение ссылается на отсутствующий стержень «${asg.targetId}».`);
          continue;
        }
        const prev = memberDistributedGlobal.get(asg.targetId) ?? { wxKNM: 0, wyKNM: 0 };
        if (asg.axis === 'x') prev.wxKNM += signedVal;
        else prev.wyKNM += signedVal;
        memberDistributedGlobal.set(asg.targetId, prev);
      }
    }
  }

  if (errors.length) return { ok: false, errors, warnings };
  return { ok: true, nodalLoadsKN, memberDistributedGlobal, warnings };
}

function solve2DFrameWeighted(
  model: StructuralModel,
  loadSourceName: string,
  loadSourceRevision: number,
  weightedCases: WeightedCase[],
  actions: LoadAction[],
  assignments: StructuralLoadAssignment[],
  thermalLoads: readonly FrameThermalLoad[] = [],
  memberPointLoads: readonly FrameMemberPointLoad[] = [],
): FrameAnalysis2DOutcome {
  const modelVal = validateStructuralModel(model);
  const errors = [...modelVal.errors];
  const warnings = [...modelVal.warnings];

  const hasZSupport = model.supports.some(s => s.uz || s.rx || s.ry);
  if (hasZSupport) {
    warnings.push('Закрепления UZ, RX, RY не участвуют в плоской 2D раме.');
  }
  const memberById = new Map(model.members.map(m => [m.id, m]));
  for (const m of model.members) {
    if (Math.abs(model.nodes.find(n => n.id === m.endNodeId)!.z - model.nodes.find(n => n.id === m.startNodeId)!.z) > 1e-6) {
      warnings.push(`Стержень «${m.name}» имеет перепад по оси Z, который проецируется в плоскость XY.`);
      break;
    }
    if (m.kind === 'beam' && (!m.inertiaMm4 || m.inertiaMm4 <= 0)) {
      errors.push(`Балочный элемент «${m.name}» требует положительного момента инерции I (мм⁴).`);
    }
  }
  for (const tl of thermalLoads) {
    if (!Number.isFinite(tl.deltaTAxialC)) errors.push('Некорректный осевой перепад температуры ΔT.');
    if ((tl.deltaTGradientC ?? 0) !== 0 && (!tl.sectionHeightM || tl.sectionHeightM <= 0)) {
      errors.push('Для температурного градиента укажите положительную высоту сечения h (м).');
    }
  }
  for (const mpl of memberPointLoads) {
    if (!memberById.has(mpl.memberId)) {
      errors.push(`Сосредоточенная нагрузка ссылается на отсутствующий стержень «${mpl.memberId}».`);
      continue;
    }
    if (!Number.isFinite(mpl.forceKN)) errors.push('Величина сосредоточенной нагрузки на стержень должна быть конечной.');
    if (!Number.isFinite(mpl.xM) || mpl.xM < 0) errors.push('Координата сосредоточенной нагрузки на стержень не может быть отрицательной.');
  }
  if (errors.length) return { ok: false, errors, warnings };

  const loadBuild = buildLoadVectorForWeightedCases(model, weightedCases, actions, assignments);
  if (!loadBuild.ok) return { ok: false, errors: loadBuild.errors, warnings: [...warnings, ...loadBuild.warnings] };
  warnings.push(...loadBuild.warnings);

  const nNodes = model.nodes.length;
  const totalDofs = nNodes * 3;
  const nodeIndex = new Map(model.nodes.map((n, i) => [n.id, i]));
  const K = Array.from({ length: totalDofs }, () => Array<number>(totalDofs).fill(0));
  const FequivGlobal = Array<number>(totalDofs).fill(0);

  // Track which nodes receive rotational flexural stiffness (only non-hinged beam ends!)
  const nodeHasRigidBeamConnection = Array<boolean>(nNodes).fill(false);

  interface ResolvedMemberPointLoad {
    xM: number;
    fxLocal: number;
    fyLocal: number;
    fxGlobal: number;
    fyGlobal: number;
  }

  interface MemberElementCache {
    memberId: string;
    kind: 'bar' | 'beam';
    startHinge: boolean;
    endHinge: boolean;
    iIdx: number;
    jIdx: number;
    L: number;
    c: number;
    s: number;
    EA: number;
    EI: number;
    areaMm2: number;
    kFull: number[][];
    fFull: number[];
    condSteps: CondensationStep[];
    qx: number;
    qy: number;
    pointLoads: ResolvedMemberPointLoad[];
  }

  const caches: MemberElementCache[] = [];

  for (const m of model.members) {
    const iIdx = nodeIndex.get(m.startNodeId)!;
    const jIdx = nodeIndex.get(m.endNodeId)!;
    const ni = model.nodes[iIdx];
    const nj = model.nodes[jIdx];
    const dx = nj.x - ni.x;
    const dy = nj.y - ni.y;
    const L = Math.hypot(dx, dy);
    if (L <= 1e-9) {
      errors.push(`Стержень «${m.name}» имеет нулевую длину в плоскости XY.`);
      continue;
    }
    const c = dx / L;
    const s = dy / L;
    const E_kPa = m.elasticModulusMPa * 1000;
    const A_m2 = m.areaMm2 * 1e-6;
    const I_m4 = (m.inertiaMm4 ?? 0) * 1e-12;
    const EA = E_kPa * A_m2;
    const EI = E_kPa * I_m4;
    const eaL = EA / L;

    const kFull = Array.from({ length: 6 }, () => Array<number>(6).fill(0));
    kFull[0][0] = eaL; kFull[0][3] = -eaL;
    kFull[3][0] = -eaL; kFull[3][3] = eaL;

    const startHinge = m.kind === 'bar' || Boolean(m.startHinge);
    const endHinge = m.kind === 'bar' || Boolean(m.endHinge);

    if (m.kind === 'beam') {
      if (!startHinge) nodeHasRigidBeamConnection[iIdx] = true;
      if (!endHinge) nodeHasRigidBeamConnection[jIdx] = true;
      const k12 = (12 * EI) / L ** 3;
      const k6 = (6 * EI) / L ** 2;
      const k4 = (4 * EI) / L;
      const k2 = (2 * EI) / L;

      kFull[1][1] = k12; kFull[1][2] = k6; kFull[1][4] = -k12; kFull[1][5] = k6;
      kFull[2][1] = k6;  kFull[2][2] = k4; kFull[2][4] = -k6;  kFull[2][5] = k2;
      kFull[4][1] = -k12; kFull[4][2] = -k6; kFull[4][4] = k12; kFull[4][5] = -k6;
      kFull[5][1] = k6;  kFull[5][2] = k2; kFull[5][4] = -k6;  kFull[5][5] = k4;
    }

    const dist = loadBuild.memberDistributedGlobal.get(m.id);
    const wx = dist?.wxKNM ?? 0;
    const wy = dist?.wyKNM ?? 0;
    const qx = wx * c + wy * s;
    const qy = -wx * s + wy * c;

    const fFull = m.kind === 'beam'
      ? [(qx * L) / 2, (qy * L) / 2, (qy * L * L) / 12, (qx * L) / 2, (qy * L) / 2, -(qy * L * L) / 12]
      : [(qx * L) / 2, (qy * L) / 2, 0, (qx * L) / 2, (qy * L) / 2, 0];

    // Add intermediate point loads on this member
    const resolvedPointLoads: ResolvedMemberPointLoad[] = [];
    for (const mpl of memberPointLoads) {
      if (mpl.memberId !== m.id) continue;
      if (mpl.xM > L + 1e-9) {
        errors.push(`Сосредоточенная нагрузка на «${m.name}» в точке x=${mpl.xM} м выходит за длину L=${L.toFixed(3)} м.`);
        continue;
      }
      const a = Math.max(0, Math.min(L, mpl.xM));
      const b = L - a;
      let fxLocal = 0;
      let fyLocal = 0;
      if (mpl.axis === 'local-x') fxLocal = mpl.forceKN;
      else if (mpl.axis === 'local-y') fyLocal = mpl.forceKN;
      else if (mpl.axis === 'global-x') { fxLocal = mpl.forceKN * c; fyLocal = -mpl.forceKN * s; }
      else { fxLocal = mpl.forceKN * s; fyLocal = mpl.forceKN * c; }

      const fxGlobal = c * fxLocal - s * fyLocal;
      const fyGlobal = s * fxLocal + c * fyLocal;
      resolvedPointLoads.push({ xM: a, fxLocal, fyLocal, fxGlobal, fyGlobal });

      fFull[0] += fxLocal * (b / L);
      fFull[3] += fxLocal * (a / L);
      if (m.kind === 'beam') {
        fFull[1] += (fyLocal * b * b * (3 * a + b)) / L ** 3;
        fFull[2] += (fyLocal * a * b * b) / L ** 2;
        fFull[4] += (fyLocal * a * a * (a + 3 * b)) / L ** 3;
        fFull[5] -= (fyLocal * a * a * b) / L ** 2;
      } else {
        fFull[1] += fyLocal * (b / L);
        fFull[4] += fyLocal * (a / L);
        if (Math.abs(fyLocal) > 1e-9) {
          warnings.push(`Поперечная сосредоточенная нагрузка на ферменный стержень «${m.name}» приведена к узловым силам без расчёта изгиба.`);
        }
      }
    }

    // Add thermal fixed-end nodal equivalent forces (sum of forces/moments is self-equilibrated)
    for (const tl of thermalLoads) {
      if (tl.memberId && tl.memberId !== m.id) continue;
      const alpha = tl.alphaPerC ?? 1.2e-5;
      if (tl.deltaTAxialC !== 0) {
        const nThermal = EA * alpha * tl.deltaTAxialC;
        fFull[0] -= nThermal;
        fFull[3] += nThermal;
      }
      const dGrad = tl.deltaTGradientC ?? 0;
      if (m.kind === 'beam' && dGrad !== 0 && tl.sectionHeightM && tl.sectionHeightM > 0) {
        const mThermal = EI * ((alpha * dGrad) / tl.sectionHeightM);
        fFull[2] -= mThermal;
        fFull[5] += mThermal;
      }
    }

    if (m.kind === 'bar' && Math.abs(qy) > 1e-9) {
      warnings.push(`Распределённая поперечная нагрузка на ферменный стержень «${m.name}» приведена к узловым силам без расчёта изгиба.`);
    }

    // Apply static condensation for end hinges on beam elements
    const releaseIndices: number[] = [];
    if (m.kind === 'beam') {
      if (startHinge) releaseIndices.push(2);
      if (endHinge) releaseIndices.push(5);
    }
    const { kCond, fCond, steps: condSteps } = condenseMemberHinges(kFull, fFull, releaseIndices);

    const T = [
      [c, s, 0, 0, 0, 0],
      [-s, c, 0, 0, 0, 0],
      [0, 0, 1, 0, 0, 0],
      [0, 0, 0, c, s, 0],
      [0, 0, 0, -s, c, 0],
      [0, 0, 0, 0, 0, 1],
    ];

    const dofMap = [iIdx * 3, iIdx * 3 + 1, iIdx * 3 + 2, jIdx * 3, jIdx * 3 + 1, jIdx * 3 + 2];

    const kTemp = Array.from({ length: 6 }, (_, r) =>
      Array.from({ length: 6 }, (_, col) => {
        let sum = 0;
        for (let p = 0; p < 6; p += 1) sum += kCond[r][p] * T[p][col];
        return sum;
      }),
    );
    for (let r = 0; r < 6; r += 1) {
      let fG = 0;
      for (let p = 0; p < 6; p += 1) fG += T[p][r] * fCond[p];
      FequivGlobal[dofMap[r]] += fG;
      for (let col = 0; col < 6; col += 1) {
        let val = 0;
        for (let p = 0; p < 6; p += 1) val += T[p][r] * kTemp[p][col];
        K[dofMap[r]][dofMap[col]] += val;
      }
    }

    caches.push({
      memberId: m.id,
      kind: m.kind,
      startHinge,
      endHinge,
      iIdx,
      jIdx,
      L,
      c,
      s,
      EA,
      EI,
      areaMm2: m.areaMm2,
      kFull,
      fFull,
      condSteps,
      qx,
      qy,
      pointLoads: resolvedPointLoads,
    });
  }

  if (errors.length) return { ok: false, errors, warnings };

  const constrained = new Set<number>();
  const springDiag = Array<number>(totalDofs).fill(0);
  let hasElasticSprings = false;
  for (const sup of model.supports) {
    const idx = nodeIndex.get(sup.nodeId);
    if (idx === undefined) continue;
    if (sup.ux) constrained.add(idx * 3);
    else if (sup.springKxKNPerM && sup.springKxKNPerM > 0) {
      springDiag[idx * 3] += sup.springKxKNPerM;
      hasElasticSprings = true;
    }
    if (sup.uy) constrained.add(idx * 3 + 1);
    else if (sup.springKyKNPerM && sup.springKyKNPerM > 0) {
      springDiag[idx * 3 + 1] += sup.springKyKNPerM;
      hasElasticSprings = true;
    }
    if (sup.rz) constrained.add(idx * 3 + 2);
    else if (sup.springRzKNMPerRad && sup.springRzKNMPerRad > 0) {
      springDiag[idx * 3 + 2] += sup.springRzKNMPerRad;
      hasElasticSprings = true;
    }
    if (sup.rigidRz) constrained.add(idx * 3 + 2);
  }
  for (let i = 0; i < nNodes; i += 1) {
    if (!nodeHasRigidBeamConnection[i] && !constrained.has(i * 3 + 2) && springDiag[i * 3 + 2] <= 0) {
      constrained.add(i * 3 + 2);
    }
  }

  const freeDofs = Array.from({ length: totalDofs }, (_, i) => i).filter(d => !constrained.has(d));
  const totalRhs = Array.from({ length: totalDofs }, (_, i) => loadBuild.nodalLoadsKN[i] + FequivGlobal[i]);

  let relativeResidual = 0;
  const uGlobal = Array<number>(totalDofs).fill(0);

  if (freeDofs.length === 0) {
    warnings.push('Все узловые степени свободы закреплены; расчёт выполнен по усилиям защемления от пролётных и температурных нагрузок.');
  } else {
    const reducedK = freeDofs.map((r, rPos) => freeDofs.map((cIdx, cPos) => K[r][cIdx] + (rPos === cPos ? springDiag[r] : 0)));
    const reducedRhs = freeDofs.map(r => totalRhs[r]);
    const solveOutcome = solveLinearSystem(reducedK, reducedRhs);
    if (!solveOutcome.ok) return { ok: false, errors: solveOutcome.errors, warnings };

    relativeResidual = solveOutcome.result.relativeResidual;
    freeDofs.forEach((dof, k) => {
      uGlobal[dof] = solveOutcome.result.solution[k];
    });
  }

  const residualForces = Array<number>(totalDofs).fill(0);
  for (let r = 0; r < totalDofs; r += 1) {
    let ku = 0;
    for (let cIdx = 0; cIdx < totalDofs; cIdx += 1) ku += K[r][cIdx] * uGlobal[cIdx];
    residualForces[r] = ku - totalRhs[r];
  }

  const displacements: FrameNodeDisplacement2D[] = model.nodes.map((n, i) => ({
    nodeId: n.id,
    uxMm: uGlobal[i * 3] * 1000,
    uyMm: uGlobal[i * 3 + 1] * 1000,
    rzRad: uGlobal[i * 3 + 2],
  }));

  const reactions: FrameSupportReaction2D[] = model.supports.map(sup => {
    const idx = nodeIndex.get(sup.nodeId)!;
    return {
      nodeId: sup.nodeId,
      rxKN: sup.ux || springDiag[idx * 3] > 0 ? residualForces[idx * 3] : 0,
      ryKN: sup.uy || springDiag[idx * 3 + 1] > 0 ? residualForces[idx * 3 + 1] : 0,
      mzKNM: sup.rz || sup.rigidRz || springDiag[idx * 3 + 2] > 0 ? residualForces[idx * 3 + 2] : 0,
    };
  });

  const memberDiagrams: FrameMemberDiagram2D[] = caches.map(cache => {
    const { iIdx, jIdx, c, s, L, kFull, fFull, condSteps, qx, qy, EI, kind, areaMm2, startHinge, endHinge, pointLoads } = cache;
    const ug = [
      uGlobal[iIdx * 3], uGlobal[iIdx * 3 + 1], uGlobal[iIdx * 3 + 2],
      uGlobal[jIdx * 3], uGlobal[jIdx * 3 + 1], uGlobal[jIdx * 3 + 2],
    ];
    const uLocalRaw = [
      c * ug[0] + s * ug[1],
      -s * ug[0] + c * ug[1],
      ug[2],
      c * ug[3] + s * ug[4],
      -s * ug[3] + c * ug[4],
      ug[5],
    ];
    const uLocalTrue = recoverReleasedLocalDofs(uLocalRaw, condSteps);

    const fEndLocal = Array.from({ length: 6 }, (_, r) => {
      let sum = 0;
      for (let col = 0; col < 6; col += 1) sum += kFull[r][col] * uLocalTrue[col];
      return sum - fFull[r];
    });

    const fx1 = fEndLocal[0];
    const fy1 = fEndLocal[1];
    const mz1 = fEndLocal[2];

    const nSamples = 20;
    const coordSet = new Set<number>();
    for (let step = 0; step <= nSamples; step += 1) coordSet.add((L * step) / nSamples);
    for (const pl of pointLoads) {
      if (pl.xM > 1e-8) coordSet.add(pl.xM - 1e-7);
      coordSet.add(pl.xM);
      if (pl.xM < L - 1e-8) coordSet.add(pl.xM + 1e-7);
    }
    const sortedX = [...coordSet].sort((a, b) => a - b);
    const samples: FrameMemberSample2D[] = [];
    let maxAbsAxialKN = 0;
    let maxAbsShearKN = 0;
    let maxAbsMomentKNM = 0;
    let maxAbsDeflectionMm = 0;

    for (const x of sortedX) {
      const xi = x / L;
      let axialKN = -fx1 - qx * x;
      let shearKN = kind === 'beam' ? fy1 + qy * x : 0;
      let momentKNM = kind === 'beam' ? -mz1 + fy1 * x + 0.5 * qy * x * x : 0;

      for (const pl of pointLoads) {
        if (x >= pl.xM - 1e-12) {
          axialKN -= pl.fxLocal;
          if (kind === 'beam') {
            shearKN += pl.fyLocal;
            momentKNM += pl.fyLocal * (x - pl.xM);
          }
        }
      }

      let vLocalM = (1 - xi) * uLocalTrue[1] + xi * uLocalTrue[4];
      if (kind === 'beam' && EI > 0) {
        const n1 = 1 - 3 * xi * xi + 2 * xi ** 3;
        const n2 = xi - 2 * xi * xi + xi ** 3;
        const n3 = 3 * xi * xi - 2 * xi ** 3;
        const n4 = -xi * xi + xi ** 3;
        vLocalM =
          n1 * uLocalTrue[1] +
          n2 * L * uLocalTrue[2] +
          n3 * uLocalTrue[4] +
          n4 * L * uLocalTrue[5] +
          ((qy * L ** 4) / (24 * EI)) * xi * xi * (1 - xi) * (1 - xi);

        for (const pl of pointLoads) {
          const a = pl.xM;
          const b = L - a;
          if (x <= a) {
            vLocalM += ((pl.fyLocal * b * b * x * x) / (6 * EI * L ** 3)) * (3 * a * L - (3 * a + b) * x);
          } else {
            const xr = L - x;
            vLocalM += ((pl.fyLocal * a * a * xr * xr) / (6 * EI * L ** 3)) * (3 * b * L - (3 * b + a) * xr);
          }
        }
      }

      const deflMm = vLocalM * 1000;
      maxAbsAxialKN = Math.max(maxAbsAxialKN, Math.abs(axialKN));
      maxAbsShearKN = Math.max(maxAbsShearKN, Math.abs(shearKN));
      maxAbsMomentKNM = Math.max(maxAbsMomentKNM, Math.abs(momentKNM));
      maxAbsDeflectionMm = Math.max(maxAbsDeflectionMm, Math.abs(deflMm));

      samples.push({
        xM: x,
        axialKN,
        shearKN,
        momentKNM,
        localDeflectionMm: deflMm,
      });
    }

    const maxStressMPa = (maxAbsAxialKN * 1000) / areaMm2;
    return {
      memberId: cache.memberId,
      lengthM: L,
      kind,
      startHinge,
      endHinge,
      axialStartKN: samples[0].axialKN,
      axialEndKN: samples[samples.length - 1].axialKN,
      shearStartKN: samples[0].shearKN,
      shearEndKN: samples[samples.length - 1].shearKN,
      momentStartKNM: samples[0].momentKNM,
      momentEndKNM: samples[samples.length - 1].momentKNM,
      maxAbsAxialKN,
      maxAbsShearKN,
      maxAbsMomentKNM,
      maxAbsDeflectionMm,
      maxStressMPa,
      samples,
    };
  });

  // Global equilibrium check (nodal + distributed + member point loads + reactions = 0)
  let sumFxKN = 0;
  let sumFyKN = 0;
  let sumMzKNM = 0;
  for (let i = 0; i < nNodes; i += 1) {
    const ni = model.nodes[i];
    const fx = loadBuild.nodalLoadsKN[i * 3];
    const fy = loadBuild.nodalLoadsKN[i * 3 + 1];
    sumFxKN += fx;
    sumFyKN += fy;
    sumMzKNM += ni.x * fy - ni.y * fx;
  }
  for (const cache of caches) {
    const ni = model.nodes[cache.iIdx];
    const nj = model.nodes[cache.jIdx];
    const dist = loadBuild.memberDistributedGlobal.get(cache.memberId);
    if (dist) {
      const xm = (ni.x + nj.x) / 2;
      const ym = (ni.y + nj.y) / 2;
      const FxDist = dist.wxKNM * cache.L;
      const FyDist = dist.wyKNM * cache.L;
      sumFxKN += FxDist;
      sumFyKN += FyDist;
      sumMzKNM += xm * FyDist - ym * FxDist;
    }
    for (const pl of cache.pointLoads) {
      const xp = ni.x + cache.c * pl.xM;
      const yp = ni.y + cache.s * pl.xM;
      sumFxKN += pl.fxGlobal;
      sumFyKN += pl.fyGlobal;
      sumMzKNM += xp * pl.fyGlobal - yp * pl.fxGlobal;
    }
  }
  for (const r of reactions) {
    const ni = model.nodes[nodeIndex.get(r.nodeId)!];
    sumFxKN += r.rxKN;
    sumFyKN += r.ryKN;
    sumMzKNM += ni.x * r.ryKN - ni.y * r.rxKN + r.mzKNM;
  }

  const imbalanceNorm = Math.hypot(sumFxKN, sumFyKN, sumMzKNM);
  if (hasElasticSprings) {
    warnings.push('В расчёте учтены упругие податливые опоры (пружины kx, ky, krz).');
  }
  if (memberPointLoads.length > 0) {
    warnings.push(`Учтены промежуточные точечные нагрузки на стержни (${memberPointLoads.length} шт.).`);
  }
  if (thermalLoads.length > 0) {
    warnings.push(`Учтены температурные воздействия (${thermalLoads.length} запис.); в статически неопределимых контурах они вызывают дополнительные усилия.`);
  }
  warnings.push('Линейно-упругий расчёт плоской рамы (2D XY) по гипотезе малых перемещений (Эйлера–Бернулли), без учёта продольно-поперечного изгиба (P-Δ).');

  return {
    ok: true,
    result: {
      modelId: model.id,
      modelRevision: model.revision,
      loadSourceName,
      loadSourceRevision,
      displacements,
      reactions,
      memberDiagrams,
      equilibrium: { sumFxKN, sumFyKN, sumMzKNM, imbalanceNorm },
      relativeResidual,
      warnings,
      engineVersion: FRAME_ENGINE_VERSION,
    },
  };
}

export function analyzeFrame2DCase(
  model: StructuralModel,
  loadCase: LoadCase,
  actions: LoadAction[],
  assignments: StructuralLoadAssignment[],
  thermalLoads: readonly FrameThermalLoad[] = [],
  memberPointLoads: readonly FrameMemberPointLoad[] = [],
): FrameAnalysis2DOutcome {
  return solve2DFrameWeighted(
    model,
    loadCase.name,
    loadCase.revision,
    [{ loadCase, factor: 1 }],
    actions,
    assignments,
    thermalLoads,
    memberPointLoads,
  );
}

export function analyzeFrame2DCombination(
  model: StructuralModel,
  combination: LoadCombination,
  allCases: LoadCase[],
  actions: LoadAction[],
  assignments: StructuralLoadAssignment[],
  thermalLoads: readonly FrameThermalLoad[] = [],
  memberPointLoads: readonly FrameMemberPointLoad[] = [],
): FrameAnalysis2DOutcome {
  const combValidation = validateLoadCombination(combination, allCases);
  if (!combValidation.valid) return { ok: false, errors: combValidation.errors, warnings: combValidation.warnings };

  const caseMap = new Map(allCases.map(c => [c.id, c]));
  const weighted: WeightedCase[] = combination.items.map(item => ({
    loadCase: caseMap.get(item.loadCaseId)!,
    factor: getCombinationFactor(item),
  }));

  const res = solve2DFrameWeighted(
    model,
    `${combination.name} (сочетание)`,
    combination.revision,
    weighted,
    actions,
    assignments,
    thermalLoads,
    memberPointLoads,
  );
  if (res.ok && combValidation.warnings.length) {
    res.result.warnings.unshift(...combValidation.warnings);
  }
  return res;
}

/** Расчёт огибающей РСУ по набору сочетаний нагрузок (экстремумы M, Q, N, прогибов и реакций опор). */
export function analyzeFrame2DEnvelope(
  model: StructuralModel,
  combinations: readonly LoadCombination[],
  allCases: LoadCase[],
  actions: LoadAction[],
  assignments: StructuralLoadAssignment[],
  thermalLoads: readonly FrameThermalLoad[] = [],
  memberPointLoads: readonly FrameMemberPointLoad[] = [],
): FrameEnvelope2DOutcome {
  if (combinations.length === 0) {
    return { ok: false, errors: ['Для построения огибающей РСУ необходимо выбрать хотя бы одно сочетание нагрузок.'], warnings: [] };
  }
  const perComb: Array<{ comb: LoadCombination; res: FrameAnalysis2DResult }> = [];
  const allWarnings = new Set<string>();
  for (const comb of combinations) {
    const out = analyzeFrame2DCombination(model, comb, allCases, actions, assignments, thermalLoads, memberPointLoads);
    if (!out.ok) {
      return { ok: false, errors: out.errors.map(e => `[${comb.name}] ${e}`), warnings: out.warnings };
    }
    out.result.warnings.forEach(w => allWarnings.add(w));
    perComb.push({ comb, res: out.result });
  }

  let maxDisplacementMm = 0;
  let maxDisplacementComb = perComb[0].comb.name;
  for (const { comb, res } of perComb) {
    for (const d of res.displacements) {
      const mag = Math.hypot(d.uxMm, d.uyMm);
      if (mag > maxDisplacementMm) {
        maxDisplacementMm = mag;
        maxDisplacementComb = comb.name;
      }
    }
  }

  const base = perComb[0].res;
  const members: FrameEnvelopeMemberSummary[] = base.memberDiagrams.map((baseDiag, mIdx) => {
    const samples: FrameEnvelopeMemberSample[] = baseDiag.samples.map((baseSmp, sIdx) => {
      let momentMaxKNM = -Infinity, momentMinKNM = Infinity;
      let shearMaxKN = -Infinity, shearMinKN = Infinity;
      let axialMaxKN = -Infinity, axialMinKN = Infinity;
      let maxAbsDeflectionMm = 0;
      for (const { res } of perComb) {
        const smp = res.memberDiagrams[mIdx].samples[sIdx];
        if (smp.momentKNM > momentMaxKNM) momentMaxKNM = smp.momentKNM;
        if (smp.momentKNM < momentMinKNM) momentMinKNM = smp.momentKNM;
        if (smp.shearKN > shearMaxKN) shearMaxKN = smp.shearKN;
        if (smp.shearKN < shearMinKN) shearMinKN = smp.shearKN;
        if (smp.axialKN > axialMaxKN) axialMaxKN = smp.axialKN;
        if (smp.axialKN < axialMinKN) axialMinKN = smp.axialKN;
        maxAbsDeflectionMm = Math.max(maxAbsDeflectionMm, Math.abs(smp.localDeflectionMm));
      }
      return { xM: baseSmp.xM, momentMaxKNM, momentMinKNM, shearMaxKN, shearMinKN, axialMaxKN, axialMinKN, maxAbsDeflectionMm };
    });

    let maxMomentPosKNM = -Infinity, maxMomentPosComb = perComb[0].comb.name;
    let maxMomentNegKNM = Infinity, maxMomentNegComb = perComb[0].comb.name;
    let maxAbsShearKN = 0, maxAbsShearComb = perComb[0].comb.name;
    let maxTensionKN = -Infinity, maxCompressionKN = Infinity;
    let maxAbsDefl = 0, maxAbsDeflComb = perComb[0].comb.name;

    for (const { comb, res } of perComb) {
      const d = res.memberDiagrams[mIdx];
      for (const s of d.samples) {
        if (s.momentKNM > maxMomentPosKNM) { maxMomentPosKNM = s.momentKNM; maxMomentPosComb = comb.name; }
        if (s.momentKNM < maxMomentNegKNM) { maxMomentNegKNM = s.momentKNM; maxMomentNegComb = comb.name; }
        if (s.axialKN > maxTensionKN) maxTensionKN = s.axialKN;
        if (s.axialKN < maxCompressionKN) maxCompressionKN = s.axialKN;
      }
      if (d.maxAbsShearKN >= maxAbsShearKN) { maxAbsShearKN = d.maxAbsShearKN; maxAbsShearComb = comb.name; }
      if (d.maxAbsDeflectionMm >= maxAbsDefl) { maxAbsDefl = d.maxAbsDeflectionMm; maxAbsDeflComb = comb.name; }
    }

    return {
      memberId: baseDiag.memberId,
      lengthM: baseDiag.lengthM,
      maxMomentPosKNM,
      maxMomentPosComb,
      maxMomentNegKNM,
      maxMomentNegComb,
      maxAbsShearKN,
      maxAbsShearComb,
      maxTensionKN,
      maxCompressionKN,
      maxAbsDeflectionMm: maxAbsDefl,
      maxAbsDeflectionComb: maxAbsDeflComb,
      samples,
    };
  });

  const reactions: FrameEnvelopeReactionSummary[] = base.reactions.map((baseR, rIdx) => {
    let rxMinKN = Infinity, rxMaxKN = -Infinity;
    let ryMinKN = Infinity, ryMaxKN = -Infinity;
    let mzMinKNM = Infinity, mzMaxKNM = -Infinity;
    for (const { res } of perComb) {
      const r = res.reactions[rIdx];
      rxMinKN = Math.min(rxMinKN, r.rxKN); rxMaxKN = Math.max(rxMaxKN, r.rxKN);
      ryMinKN = Math.min(ryMinKN, r.ryKN); ryMaxKN = Math.max(ryMaxKN, r.ryKN);
      mzMinKNM = Math.min(mzMinKNM, r.mzKNM); mzMaxKNM = Math.max(mzMaxKNM, r.mzKNM);
    }
    return { nodeId: baseR.nodeId, rxMinKN, rxMaxKN, ryMinKN, ryMaxKN, mzMinKNM, mzMaxKNM };
  });

  return {
    ok: true,
    result: {
      modelId: model.id,
      combinationNames: perComb.map(p => p.comb.name),
      members,
      reactions,
      maxDisplacementMm,
      maxDisplacementComb,
      warnings: [...allWarnings],
    },
  };
}

import { describe, expect, it } from 'vitest';
import {
  computeColumnFormworkNode,
  computeRoofParapetNode,
  computeSlabOnWallNode,
  computeSteelBoltJointNode,
} from '../src/core/geometry/typicalNodes';

describe('Типовые узлы и примыкания', () => {
  it('считает опирание плиты перекрытия на стену', () => {
    const res = computeSlabOnWallNode({ slabThicknessMm: 200, bearingDepthMm: 200, wallThicknessMm: 300, lengthM: 6 });
    expect(res.title).toContain('Опирание плиты');
    expect(res.spec).toHaveLength(3);
    expect(res.spec[0].unitLabel).toBe('м³');
    expect(res.spec[0].quantity).toBeCloseTo(0.024, 3);
    expect(res.spec[1].quantity).toBeCloseTo(1.2, 2);
    expect(res.spec[2].quantity).toBeCloseTo(1.2, 2);
    expect(res.steps).toHaveLength(3);
  });

  it('считает примыкание кровли к парапету', () => {
    const res = computeRoofParapetNode({ upstandHeightMm: 300, runLengthM: 10, insulationThicknessMm: 150 });
    expect(res.spec).toHaveLength(4);
    expect(res.spec[0].quantity).toBeCloseTo(5.5, 2);
    expect(res.spec[1].quantity).toBeCloseTo(10, 2);
    expect(res.spec[3].quantity).toBeCloseTo(1.5, 3);
    expect(res.steps).toHaveLength(2);
  });

  it('считает узел КМ с болтами и пластиной', () => {
    const res = computeSteelBoltJointNode({
      boltDiameterMm: 20, boltCount: 4, plateThicknessMm: 10, plateWidthMm: 150, plateLengthMm: 200,
    });
    expect(res.spec[0].quantity).toBe(4);
    expect(res.spec[2].quantity).toBe(8);
    expect(res.spec[3].unitLabel).toBe('кг');
    expect(res.spec[3].quantity).toBeCloseTo(2.36, 2);
    expect(res.summary).toContain('М20');
    expect(res.steps[0].result).toBe('50 мм');
    expect(res.steps[1].result).toBe('30 мм');
  });

  it('считает опалубку монолитной колонны', () => {
    const res = computeColumnFormworkNode({ sectionAMm: 400, sectionBMm: 400, columnHeightM: 3, clampStepMm: 500 });
    expect(res.spec).toHaveLength(3);
    expect(res.spec[0].quantity).toBeCloseTo(4.8, 2);
    expect(res.spec[1].quantity).toBeCloseTo(0.48, 3);
    expect(res.spec[2].quantity).toBe(7);
    expect(res.steps).toHaveLength(4);
  });

  it('отклоняет неположительные размеры', () => {
    expect(() => computeSlabOnWallNode({ slabThicknessMm: 0, bearingDepthMm: 200, wallThicknessMm: 300, lengthM: 6 })).toThrow();
    expect(() => computeRoofParapetNode({ upstandHeightMm: 300, runLengthM: -1, insulationThicknessMm: 150 })).toThrow();
    expect(() => computeColumnFormworkNode({ sectionAMm: 400, sectionBMm: 0, columnHeightM: 3, clampStepMm: 500 })).toThrow();
  });
});

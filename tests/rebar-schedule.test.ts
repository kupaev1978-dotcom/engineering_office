import { describe, expect, it } from 'vitest';
import { calculateRebarCutLengthMm, evaluateRebarSchedule, exportRebarBbsDocx, exportRebarBbsXlsx, optimizeBarCutting } from '../src/core/field/rebarSchedule';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';

describe('Rebar PRO bending schedule (BBS) and 11.7m cutting optimization', () => {
  it('computes cut lengths with bend deduction for standard bent shapes', () => {
    const uLen = calculateRebarCutLengthMm({
      id: '1', mark: 'П1', shape: 'u-shape', diameterMm: 12, grade: 'A500C',
      dimAMm: 220, dimBMm: 450, dimCMm: 0, dimDMm: 0, count: 10, deductBendAllowance: true,
    });
    // 220 + 2*450 - 2*(1.7*12) = 1120 - 40.8 = 1079
    expect(uLen).toBe(1079);

    const stirrup = calculateRebarCutLengthMm({
      id: '2', mark: 'Х1', shape: 'stirrup', diameterMm: 8, grade: 'A240',
      dimAMm: 220, dimBMm: 420, dimCMm: 90, dimDMm: 0, count: 20, deductBendAllowance: false,
    });
    // 2*(220+420) + 2*90 = 1460
    expect(stirrup).toBe(1460);
  });

  it('packs cuts into 11.7m bars efficiently via First-Fit Decreasing and exports Word/Excel', async () => {
    const evaluated = evaluateRebarSchedule([
      { id: '1', mark: 'П1', shape: 'straight', diameterMm: 12, grade: 'A500C', dimAMm: 5500, dimBMm: 0, dimCMm: 0, dimDMm: 0, count: 4 },
      { id: '2', mark: 'П2', shape: 'straight', diameterMm: 12, grade: 'A500C', dimAMm: 600, dimBMm: 0, dimCMm: 0, dimDMm: 0, count: 4 },
    ]);
    // Optimal packing: 2 bars of 11700 mm each holding [5500, 5500, 600] (5500+4+5500+4+600 = 11608 <= 11700) + 2 remaining 600s wait:
    // Actually FFD sorts [5500x4, 600x4]:
    // Bin 1: 5500 + 5500 + 600 = 11608 (rem 92); Bin 2: 5500 + 5500 + 600 = 11608; Bin 3: 600 + 600 -> 3 bars total!
    const plans = optimizeBarCutting(evaluated.rows, 11700, 4);
    expect(plans).toHaveLength(1);
    expect(plans[0].totalBarsNeeded).toBe(3);
    expect(plans[0].usedLengthM).toBeCloseTo(24.4, 3);

    const docx = readZip(new Uint8Array(await exportRebarBbsDocx('Объект', evaluated, plans).arrayBuffer()));
    expect(utf8.decode(docx.get('word/document.xml')!)).toContain('Ведомость деталей');
    const xlsx = readZip(new Uint8Array(await exportRebarBbsXlsx('Объект', evaluated, plans).arrayBuffer()));
    expect(xlsx.has('xl/worksheets/sheet3.xml')).toBe(true);
  });
});

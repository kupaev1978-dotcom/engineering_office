import { describe, expect, it } from 'vitest';
import type { LoadCase } from '../src/core/loads/model';
import type { LoadCombination } from '../src/core/loads/combinationModel';
import { validateLoadCombination, getCombinationFactor } from '../src/core/loads/combinationOperations';
const cases: LoadCase[] = [
 { id:'g', projectId:'p', name:'Постоянное', kind:'permanent', description:'', normDocumentId:null, normReference:'', createdAt:'2026-01-01', updatedAt:'2026-01-01', revision:1 },
 { id:'q', projectId:'p', name:'Временное', kind:'variable', description:'', normDocumentId:null, normReference:'', createdAt:'2026-01-01', updatedAt:'2026-01-01', revision:1 },
 { id:'s', projectId:'p', name:'Сейсмика', kind:'seismic', description:'', normDocumentId:null, normReference:'', createdAt:'2026-01-01', updatedAt:'2026-01-01', revision:1 },
];
const base = (): LoadCombination => ({ id:'c', projectId:'p', name:'Сочетание', kind:'ultimate', limitState:'first', items:[{loadCaseId:'g',role:'permanent',gammaF:1.1,psi:1,sourceReference:'СП, п. 7',note:''},{loadCaseId:'q',role:'leading',gammaF:1.2,psi:0.7,sourceReference:'СП, п. 6',note:''}], normDocumentId:null,normDesignation:'СП 20.13330.2016',normEdition:'Изм. 1–6',normClause:'6',verificationStatus:'unverified',createdAt:'2026-01-01',updatedAt:'2026-01-01',revision:1 });
describe('load combinations', () => {
 it('accepts a manually specified combination with project-local cases', () => { expect(validateLoadCombination(base(), cases).valid).toBe(true); });
 it('calculates the row multiplier as gammaF times psi', () => { expect(getCombinationFactor(base().items[1])).toBeCloseTo(0.84); });
 it('rejects duplicate cases and invalid factors', () => { const item = base(); item.items.push({ ...item.items[0] }); item.items[1].psi = 1.5; const result = validateLoadCombination(item, cases); expect(result.valid).toBe(false); expect(result.errors.join(' ')).toContain('более одного раза'); expect(result.errors.join(' ')).toContain('диапазоне'); });
 it('rejects a load case from another project', () => { const item = base(); item.items[0].loadCaseId = 'absent'; expect(validateLoadCombination(item, cases).valid).toBe(false); });
 it('requires complete norm citation when user marks the combination checked', () => { const item = base(); item.verificationStatus = 'checked'; item.normClause = ''; expect(validateLoadCombination(item, cases).valid).toBe(false); });
 it('warns when coefficients have no source and are unverified', () => { const item = base(); item.items[1].sourceReference = ''; const result = validateLoadCombination(item, cases); expect(result.warnings.length).toBeGreaterThan(0); });
 it('rejects a limit-state group inconsistent with the combination kind', () => { const item = base(); item.limitState = 'second'; expect(validateLoadCombination(item, cases).valid).toBe(false); });
});

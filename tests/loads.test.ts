import { describe, expect, it } from 'vitest';
import { loadActionSignedValue, validateLoadAction, validateLoadCase } from '../src/core/loads/operations';
import type { LoadAction, LoadCase } from '../src/core/loads/model';
const baseCase: LoadCase = { id:'case-1', projectId:'project-1', name:'Постоянные', kind:'permanent', description:'', normDocumentId:null, normReference:'', createdAt:'2026-01-01T00:00:00.000Z', updatedAt:'2026-01-01T00:00:00.000Z', revision:1 };
const baseAction: LoadAction = { id:'action-1', loadCaseId:'case-1', projectId:'project-1', elementId:null, name:'Нагрузка', distribution:'area', value:5, unit:'kN/m2', axis:'z', sign:-1, sourceReference:'', note:'', createdAt:'2026-01-01T00:00:00.000Z', updatedAt:'2026-01-01T00:00:00.000Z', revision:1 };
describe('load domain validation', () => {
 it('accepts a valid load case and warns when no norm document is attached', () => { const result=validateLoadCase(baseCase); expect(result.valid).toBe(true); expect(result.warnings).toHaveLength(1); });
 it('requires a dimensionally compatible unit for distribution form', () => { expect(validateLoadAction(baseAction).valid).toBe(true); expect(validateLoadAction({...baseAction,unit:'kN/m'}).errors).toContain('Для выбранной формы распределения требуется единица kN/m2.'); });
 it('rejects non-finite and non-positive magnitudes', () => { expect(validateLoadAction({...baseAction,value:0}).valid).toBe(false); expect(validateLoadAction({...baseAction,value:Number.NaN}).valid).toBe(false); });
 it('keeps sign separate and returns signed scalar', () => { expect(loadActionSignedValue(baseAction)).toBe(-5); expect(loadActionSignedValue({...baseAction,sign:1})).toBe(5); });
 it('rejects invalid project and revision references in a case', () => { expect(validateLoadCase({...baseCase,projectId:'',revision:0}).errors).toHaveLength(2); });
});

import { describe, expect, it } from 'vitest';
import { memberLength, validateStructuralModel } from '../src/core/structural/operations';
import type { StructuralModel } from '../src/core/structural/model';
const model: StructuralModel = { id:'m1',projectId:'p1',name:'Схема',description:'',revision:1,createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z',
 nodes:[{id:'n1',modelId:'m1',name:'A',x:0,y:0,z:0,createdAt:'x',updatedAt:'x'},{id:'n2',modelId:'m1',name:'B',x:3,y:4,z:0,createdAt:'x',updatedAt:'x'}],
 members:[{id:'e1',modelId:'m1',name:'AB',startNodeId:'n1',endNodeId:'n2',kind:'bar',materialName:'Сталь',elasticModulusMPa:200000,areaMm2:1000,inertiaMm4:null,createdAt:'x',updatedAt:'x'}],
 supports:[{id:'s1',modelId:'m1',nodeId:'n1',kind:'fixed',ux:true,uy:true,uz:true,rx:true,ry:true,rz:true,createdAt:'x',updatedAt:'x'}]};
describe('structural model foundation',()=>{
 it('validates a connected bar model and calculates geometric length',()=>{expect(validateStructuralModel(model).valid).toBe(true);expect(memberLength(model,'e1')).toBe(5);});
 it('rejects a member referencing a missing node',()=>{const broken={...model,members:[{...model.members[0],endNodeId:'missing'}]};expect(validateStructuralModel(broken).errors.some(e=>e.includes('отсутствующий узел'))).toBe(true);});
 it('rejects zero length and non-positive section area',()=>{const broken={...model,nodes:model.nodes.map(n=>({...n,x:0,y:0})),members:[{...model.members[0],areaMm2:0}]};expect(validateStructuralModel(broken).valid).toBe(false);});
 it('requires inertia for beam elements',()=>{const broken={...model,members:[{...model.members[0],kind:'beam' as const,inertiaMm4:null}]};expect(validateStructuralModel(broken).errors.some(e=>e.includes('момент инерции'))).toBe(true);});
 it('requires at least one constrained degree of freedom per support',()=>{const broken={...model,supports:[{...model.supports[0],ux:false,uy:false,uz:false,rx:false,ry:false,rz:false}]};expect(validateStructuralModel(broken).valid).toBe(false);});
 it('accepts a support constrained only by rigid rotational restraint rigidRz',()=>{const withRigid={...model,supports:[{...model.supports[0],ux:false,uy:false,uz:false,rx:false,ry:false,rz:false,rigidRz:true}]};expect(validateStructuralModel(withRigid).valid).toBe(true);});
});

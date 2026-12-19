import { describe, expect, it } from 'vitest';
import { calculateGeometry, createGeometryModel, reviseGeometryModel } from '../src/core/geometry/operations';
describe('geometry core',()=>{
 it('calculates rectangle perimeter and area',()=>expect(calculateGeometry({kind:'rectangle',width:4,height:3})).toEqual({perimeterM:14,areaM2:12}));
 it('calculates circle metrics',()=>{const r=calculateGeometry({kind:'circle',radius:2});expect(r.areaM2).toBeCloseTo(Math.PI*4);expect(r.perimeterM).toBeCloseTo(Math.PI*4);});
 it('calculates prism volume and surface area',()=>expect(calculateGeometry({kind:'rectangular-prism',width:2,height:3,depth:4})).toEqual({areaM2:52,volumeM3:24}));
 it('calculates cylinder volume',()=>expect(calculateGeometry({kind:'cylinder',radius:1,height:5}).volumeM3).toBeCloseTo(5*Math.PI));
 it('calculates polygon area and perimeter',()=>expect(calculateGeometry({kind:'polygon',points:[{x:0,y:0},{x:4,y:0},{x:4,y:3},{x:0,y:3}]})).toEqual({perimeterM:14,areaM2:12}));
 it('rejects degenerate and non-finite dimensions',()=>{expect(()=>calculateGeometry({kind:'rectangle',width:0,height:2})).toThrow();expect(()=>calculateGeometry({kind:'segment',start:{x:0,y:0},end:{x:0,y:0}})).toThrow();});
 it('creates immutable revision snapshots',()=>{const model=createGeometryModel({projectId:'p1',name:'Плита',parameters:{kind:'rectangle',width:5,height:4}});const result=reviseGeometryModel(model,{kind:'rectangle',width:6,height:4});expect(result.model.revision).toBe(2);expect(result.model.metrics.areaM2).toBe(24);expect(result.revision.snapshot.metrics.areaM2).toBe(24);expect(model.metrics.areaM2).toBe(20);});
});

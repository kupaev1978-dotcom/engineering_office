import { describe, expect, it } from 'vitest';
import { calculateSectionMetrics, createSectionModel, reviseSectionModel, validateSectionGeometry } from '../src/core/geometry/sections/operations';
import type { SectionGeometry } from '../src/core/geometry/sections/model';
const rectangle=(x0:number,y0:number,x1:number,y1:number)=>({points:[{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}]});
describe('engineering section geometry',()=>{
 it('calculates rectangle area, perimeter and centroid',()=>{const m=calculateSectionMetrics({regions:[{outer:rectangle(0,0,4,3),holes:[]}]});expect(m.areaM2).toBe(12);expect(m.perimeterM).toBe(14);expect(m.centroid).toEqual({x:2,y:1.5});});
 it('subtracts holes from area and perimeter remains boundary sum',()=>{const m=calculateSectionMetrics({regions:[{outer:rectangle(0,0,4,4),holes:[rectangle(1,1,2,2)]}]});expect(m.areaM2).toBe(15);expect(m.perimeterM).toBe(20);expect(m.centroid.x).toBeCloseTo(61/30);expect(m.centroid.y).toBeCloseTo(61/30);expect(m.holeCount).toBe(1);});
 it('supports multiple disjoint components',()=>{const m=calculateSectionMetrics({regions:[{outer:rectangle(0,0,1,1),holes:[]},{outer:rectangle(3,0,5,1),holes:[]}]});expect(m.areaM2).toBe(3);expect(m.centroid.x).toBeCloseTo(8.5/3, 10);expect(m.componentCount).toBe(2);});
 it('calculates static first moments about global X and Y axes',()=>{const m=calculateSectionMetrics({regions:[{outer:rectangle(0,0,4,3),holes:[]}]});expect(m.firstMomentXM3).toBeCloseTo(18,10);expect(m.firstMomentYM3).toBeCloseTo(24,10);});
 it('is independent of outer ring winding',()=>{const m=calculateSectionMetrics({regions:[{outer:{points:[{x:0,y:0},{x:0,y:3},{x:4,y:3},{x:4,y:0}]},holes:[]}]});expect(m.areaM2).toBe(12);expect(m.centroid.x).toBe(2);});
 it('rejects self-intersecting rings',()=>{const g:SectionGeometry={regions:[{outer:{points:[{x:0,y:0},{x:2,y:2},{x:0,y:2},{x:2,y:0}]},holes:[]}]};expect(()=>validateSectionGeometry(g)).toThrow(/самопересечение/);});
 it('rejects holes outside or touching outer boundary',()=>{expect(()=>calculateSectionMetrics({regions:[{outer:rectangle(0,0,4,4),holes:[rectangle(4,1,5,2)]}]})).toThrow(/внутри/);});
 it('rejects intersecting or nested holes',()=>{expect(()=>calculateSectionMetrics({regions:[{outer:rectangle(0,0,10,10),holes:[rectangle(1,1,5,5),rectangle(2,2,3,3)]}]})).toThrow(/Отверстия/);});
 it('rejects overlapping compound regions',()=>{expect(()=>calculateSectionMetrics({regions:[{outer:rectangle(0,0,3,3),holes:[]},{outer:rectangle(2,2,4,4),holes:[]}]})).toThrow(/Составные области/);});
 it('creates and revises immutable snapshots',()=>{const g={regions:[{outer:rectangle(0,0,2,2),holes:[]}]};const model=createSectionModel({projectId:'p',name:'Сечение',geometry:g});const next=reviseSectionModel(model,{regions:[{outer:rectangle(0,0,3,2),holes:[]}]});expect(model.revision).toBe(1);expect(next.model.revision).toBe(2);expect(next.revision.snapshot.metrics.areaM2).toBe(6);});
 it('rejects degenerate and non-finite rings',()=>{expect(()=>calculateSectionMetrics({regions:[{outer:{points:[{x:0,y:0},{x:1,y:1},{x:2,y:2}]},holes:[]}]})).toThrow();expect(()=>calculateSectionMetrics({regions:[{outer:{points:[{x:0,y:0},{x:1,y:0},{x:NaN,y:1}]},holes:[]}]})).toThrow();});
});

import { describe, expect, it } from 'vitest';
import { closestPointOnSegment, distance, drawingToSvg, reviseDrawing, segmentIntersection, snapAdvanced, snapCoordinate, snapToGrid, validateDrawingEntities } from '../src/core/geometry/editor/operations';
import type { DrawingEntity } from '../src/core/geometry/editor/model';
const base:DrawingEntity[]=[
 {id:'a',kind:'segment',name:'AB',start:{x:0,y:0},end:{x:4,y:4}},
 {id:'b',kind:'segment',name:'CD',start:{x:0,y:4},end:{x:4,y:0}},
 {id:'p',kind:'point',name:'P',position:{x:1,y:1}}
];
describe('2D coordinate editor domain',()=>{
 it('calculates segment intersection',()=>expect(segmentIntersection({x:0,y:0},{x:4,y:4},{x:0,y:4},{x:4,y:0})).toEqual({x:2,y:2}));
 it('snaps to a nearby existing point',()=>{const r=snapCoordinate({x:1.04,y:1.02},base,.1);expect(r.snapped).toBe(true);expect(r.kind).toBe('point');expect(r.point).toEqual({x:1,y:1});});
 it('snaps to an intersection',()=>{const r=snapCoordinate({x:2.03,y:2.02},base,.1);expect(r.snapped).toBe(true);expect(r.kind).toBe('intersection');});
 it('leaves distant coordinates unchanged',()=>expect(snapCoordinate({x:9,y:9},base,.1).snapped).toBe(false));
 it('rejects invalid coordinates and zero segments',()=>{expect(()=>validateDrawingEntities([{id:'x',kind:'point',name:'X',position:{x:NaN,y:0}}])).toThrow();expect(()=>validateDrawingEntities([{id:'x',kind:'segment',name:'X',start:{x:0,y:0},end:{x:0,y:0}}])).toThrow();});
 it('validates polylines',()=>expect(()=>validateDrawingEntities([{id:'x',kind:'polyline',name:'L',points:[{x:0,y:0}],closed:false}])).toThrow());
 it('creates a new immutable revision snapshot',()=>{const d={id:'d',projectId:'p',name:'D',unit:'m' as const,entities:[],revision:1,createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z'};const r=reviseDrawing(d,[{id:'p1',kind:'point',name:'P1',position:{x:2,y:3}}]);expect(r.drawing.revision).toBe(2);expect(r.revision.snapshot.entities).toHaveLength(1);expect(d.entities).toHaveLength(0);});
 it('measures distance in model units',()=>expect(distance({x:0,y:0},{x:3,y:4})).toBe(5));
});


describe('drawing editor 1.4 tools',()=>{
 it('snaps to a midpoint and a perpendicular projection',()=>{const r=snapAdvanced({x:2,y:.02},[{id:'s',kind:'segment',name:'S',start:{x:0,y:0},end:{x:4,y:0}}],.1);expect(r.point).toEqual({x:2,y:0});});
 it('snaps to the coordinate grid',()=>expect(snapToGrid({x:1.24,y:2.26},.5)).toEqual({x:1,y:2.5}));
 it('projects onto a finite segment',()=>expect(closestPointOnSegment({x:5,y:2},{x:0,y:0},{x:4,y:0})).toEqual({x:4,y:0}));
 it('validates dimension entities and rejects non-finite offsets',()=>{const d:DrawingEntity={id:'d',kind:'dimension',name:'Размер',start:{x:0,y:0},end:{x:3,y:0},offset:1};expect(()=>validateDrawingEntities([d])).not.toThrow();expect(()=>validateDrawingEntities([{...d,offset:Infinity}])).toThrow();});
 it('exports SVG with dimension labels and drawing bounds',()=>{const d={id:'d',projectId:'p',name:'Схема',unit:'m' as const,entities:[{id:'d1',kind:'dimension' as const,name:'Размер',start:{x:0,y:0},end:{x:3,y:0},offset:1}],revision:1,createdAt:'',updatedAt:''};const svg=drawingToSvg(d);expect(svg).toContain('<svg');expect(svg).toContain('3 м');expect(svg).toContain('width=');});
});

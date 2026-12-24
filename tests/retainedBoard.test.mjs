import test from 'node:test';
import assert from 'node:assert/strict';
import {retainedBoard} from '../src/retainedBoard.ts';
const snapshot={scope:'10/55',tripId:'a',date:'2026-12-24',index:2,stops:['a','b','c'],destination:'Řepy',at:1000};
test('temporary missing trip retains display only',()=>assert.equal(retainedBoard(snapshot,'10/55','','',2000),snapshot));
test('different selection, trip or date cannot reuse timetable',()=>{
 for(const args of [['10/56','',''],['10/55','b',''],['10/55','a','2026-12-25'],['','','']])assert.equal(retainedBoard(snapshot,...args,2000),null);
});
test('retention expires and rejects backwards clock',()=>{
 assert.equal(retainedBoard(snapshot,'10/55','a','',181000),snapshot);
 assert.equal(retainedBoard(snapshot,'10/55','a','',181001),null);
 assert.equal(retainedBoard(snapshot,'10/55','a','',999),null);
});

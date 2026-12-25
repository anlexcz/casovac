import test from 'node:test';
import assert from 'node:assert/strict';
import {headwayIndicator} from '../src/headwayIndicator.ts';
test('headway indicator keeps age and terminal phase independent',()=>{
 const t=1000000;
 for(const [age,quality] of [[0,'fresh'],[90000,'fresh'],[90001,'last-known'],[180000,'last-known'],[180001,'expired']]){
  assert.equal(headwayIndicator(t,t+age,'running').quality,quality);
  assert.equal(headwayIndicator(t,t+age,'terminal-wait').terminal,true);
  assert.equal(headwayIndicator(t,t+age,'running').terminal,false);
 }
 assert.equal(headwayIndicator(null,t,'before-service').terminal,true);
 assert.equal(headwayIndicator(null,t,'running').quality,'unknown');
});

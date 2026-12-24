import test from 'node:test';
import assert from 'node:assert/strict';
import {dwellSeconds,relevantWindows,DEFAULT_NEIGHBOUR_SETTINGS} from '../src/stopNeighbours.ts';
import {parseNeighbourBoard} from '../src/stopNeighbourBoard.ts';
test('six minute dwell extends the inclusive arrival window',()=>{
 const stop={id:'X',arrival:'19:24:00',departure:'19:30:00'};
 const departures=[-121,-120,180,480,481].map((delta,i)=>({trip:{id:String(i)},route:{short_name:'91',type:0},stop:{id:'X'},scheduledSeconds:19*3600+24*60+delta}));
 const result=parseNeighbourBoard({board:{departures},stop,ownTripId:'own',ownStops:[stop],ownIndex:0,ownDelay:0,settings:DEFAULT_NEIGHBOUR_SETTINGS,distance:1,features:[]});
 assert.deepEqual(result.rows.map(r=>r.tripId),['1','2','3']);
});
test('normal, missing and midnight GTFS times',()=>{
 assert.equal(dwellSeconds({arrival:'23:59:00',departure:'24:05:00'}),360);
 assert.equal(dwellSeconds({arrival:'',departure:'19:30:00'}),0);
 assert.deepEqual(relevantWindows(DEFAULT_NEIGHBOUR_SETTINGS,1,{arrival:'19:30:00',departure:'19:30:00'}),{before:120,after:120});
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {departureClock} from '../src/departureClock.ts';
test('terminal countdown remains visible before registration',()=>{
 for(const seconds of [60,0,-60])assert.deepEqual(departureClock(seconds,true,true,false),{clock:'clockTerminal',hideOffset:false});
});
test('registration changes color without hiding countdown',()=>{
 assert.deepEqual(departureClock(60,true,true,true),{clock:'clockEarly',hideOffset:false});
 assert.deepEqual(departureClock(0,true,true,true),{clock:'clockReady',hideOffset:false});
});
test('unknown time and nonterminal neutral remain hidden',()=>{
 assert.equal(departureClock(null,true,true,false).hideOffset,true);
 assert.equal(departureClock(60,true,false,false).hideOffset,true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readRouteFeatures,mergeRouteSnapshot} from '../src/neighbourRouteCache.ts';
test('malformed response is not a successful empty snapshot',()=>{
 assert.throws(()=>readRouteFeatures({}));
 assert.deepEqual(readRouteFeatures({features:[]}),[]);
});
test('empty route response remains a valid snapshot',()=>{
 assert.deepEqual(mergeRouteSnapshot(undefined,[],1000,180000),{features:[],at:1000});
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {PeerNotFoundCache,PEER_NOT_FOUND_TTL_MS} from '../src/peerNotFoundCache.ts';
test('404 suppresses only the exact dated trip until expiry',()=>{
 const c=new PeerNotFoundCache();
 c.record('2026-12-25:A',404,1000);
 assert.equal(c.blocked('2026-12-25:A',1000+PEER_NOT_FOUND_TTL_MS-1),true);
 assert.equal(c.blocked('2026-12-26:A',1001),false);
 assert.equal(c.blocked('2026-12-25:B',1001),false);
 assert.equal(c.blocked('2026-12-25:A',1000+PEER_NOT_FOUND_TTL_MS),false);
});
test('other failures never enter negative cache',()=>{
 const c=new PeerNotFoundCache();
 for(const status of [401,403,429,500,503])c.record('A',status,1000);
 assert.equal(c.blocked('A',1001),false);
});
test('cache is bounded and can be invalidated',()=>{
 const c=new PeerNotFoundCache(60000,2);
 for(const key of ['A','B','C'])c.record(key,404,1000);
 assert.equal(c.blocked('A',1001),false);
 assert.equal(c.blocked('B',1001),true);
 c.clear('B');assert.equal(c.blocked('B',1001),false);
 c.clear();assert.equal(c.blocked('C',1001),false);
});

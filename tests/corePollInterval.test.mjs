import test from 'node:test';
import assert from 'node:assert/strict';
import {corePollInterval} from '../src/corePollInterval.ts';
test('only verified moving current route slows fleet polling',()=>{
 const local={reason:'active',candidate:{route:'93',state:'on_track'}};
 assert.equal(corePollInterval(local,'93'),120000);
 assert.equal(corePollInterval(local,'10'),60000);
 assert.equal(corePollInterval({...local,candidate:{route:'93',state:'at_stop'}},'93'),60000);
 assert.equal(corePollInterval({reason:'stale',candidate:null},'93'),60000);
});

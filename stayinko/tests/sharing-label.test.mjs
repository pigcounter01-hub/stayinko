import test from 'node:test';
import assert from 'node:assert/strict';
import {communityPostKind} from '../dist/community-layout.js';

test('sharing post card badge is Sharing, not Free talk',()=>{
  assert.deepEqual(
    communityPostKind({topic:'Sharing',post_details:{kind:'general'}}),
    ['sharing','Sharing']);
  assert.deepEqual(
    communityPostKind({topic:'',post_details:{kind:'general'}}),
    ['free','Free talk']);
});

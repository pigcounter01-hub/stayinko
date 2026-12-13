import {test} from 'node:test';
import assert from 'node:assert/strict';
import {translatePost} from '../dist/post-translation.js';

test('uses the browser translator for the selected language pair and releases it',async ()=>{
  let released = false;
  const browserTranslator = {
    async availability(options) {
      assert.deepEqual(options,{sourceLanguage:'en',targetLanguage:'ko'});
      return 'downloadable';
    },
    async create({monitor}) {
      monitor({addEventListener(_type,listener){listener({loaded:0.5});}});
      return {
        async translate(text) {
          assert.equal(text,'Hello');
          return '안녕하세요';
        },
        destroy(){released = true;},
      };
    },
  };
  const updates = [];
  assert.deepEqual(await translatePost('Hello','ko',browserTranslator,value=>updates.push(value)),
    {status:'translated',text:'안녕하세요'});
  assert.deepEqual(updates,[50]);
  assert.equal(released,true);
});

test('reports a missing browser feature and failed translations',async ()=>{
  assert.deepEqual(await translatePost('안녕','en',null),{status:'unavailable'});
  assert.deepEqual(await translatePost('안녕','en',{async availability(){return 'unavailable';}}),{status:'unavailable'});
  assert.deepEqual(await translatePost('안녕','en',{
    async availability(){return 'available';},
    async create(){throw new Error('model unavailable');},
  }),{status:'failed'});
});

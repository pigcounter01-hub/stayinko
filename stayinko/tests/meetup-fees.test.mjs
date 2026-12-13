import assert from 'node:assert/strict';
import {test} from 'node:test';
import {formatMeetupFee,meetupFeeMinor} from '../dist/meetup-fees.js';

test('uses the correct minor units and validates amount bounds',()=>{
  assert.equal(meetupFeeMinor('15000','KRW'),15000);
  assert.equal(meetupFeeMinor('19.99','USD'),1999);
  assert.equal(meetupFeeMinor('2.5','EUR'),250);
  assert.equal(meetupFeeMinor('0','JPY'),0);
  for (const [amount,currency] of [['2.5','KRW'],['1.001','GBP'],['-1','USD'],['1e3','USD'],['10000001','JPY'],['1','XX']]) {
    assert.equal(meetupFeeMinor(amount,currency),null);
  }
  assert.equal(formatMeetupFee(1999,'USD','en').replace(/\s/g,' '),'USD 19.99');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const dist=new URL('../dist/',import.meta.url);
const read=name=>readFileSync(new URL(name,dist),'utf8');

test('settings holds only essential sections and keeps my activity',()=>{
  const app=read('app.js');
  for(const label of ['My Korea Memories','My posts','Saved','Account','Edit profile','Change password',
    'Delete account','Notifications','Language','Privacy','Blocked members','Download my data',
    'Support','Frequently asked questions','Contact us','Report an error',
    'App info','Terms of Service','Privacy Policy','App version']){
    assert.ok(app.includes(label),label);
  }
  assert.ok(app.includes('data-settings-notifications'));
  assert.ok(app.includes('data-support-form="inquiry"'));
  assert.ok(app.includes('data-support-form="error"'));
  assert.ok(app.includes("submit_support_request"));
  for(const absent of ['Dark mode','Subscription','Payment methods','Biometric','Auto-translate']){
    assert.ok(!app.includes(absent),absent);
  }
  const alerts=read('member-alerts.js');
  assert.ok(alerts.includes('mountSettingsNotifications'));
  assert.ok(alerts.includes('All notifications'));
  assert.ok(alerts.includes('Message notifications'));
  assert.ok(alerts.includes('Comment and like notifications'));
  const profile=read('member-profile.js');
  assert.ok(profile.includes("panel.id = 'blocked-members'"));
  const operator=read('help-operator.js');
  assert.ok(operator.includes('operator_support_requests'));
  const migration=readFileSync(new URL('../supabase/migrations/20261213073000_support_requests.sql',import.meta.url),'utf8');
  assert.ok(migration.includes('stayinko_private.support_requests'));
  assert.ok(migration.includes('submit_support_request'));
});

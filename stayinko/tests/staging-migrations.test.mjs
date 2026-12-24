import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const migrations = new URL('../supabase/migrations/',import.meta.url);
const host = '11111111-1111-4111-8111-111111111111';
const guest = '22222222-2222-4222-8222-222222222222';
const outsider = '33333333-3333-4333-8333-333333333333';

test('a fresh isolated database supports the core flows and enforces account boundaries',async ()=>{
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      grant create on schema public to public, authenticated;
      create schema auth;
      create schema storage;
      create table auth.users(id uuid primary key,email text,created_at timestamptz default now(),email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      grant usage on schema auth to authenticated,anon;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
      create function storage.foldername(path text) returns text[] language sql immutable
      as $stub$ select (string_to_array(path,'/'))[1:cardinality(string_to_array(path,'/'))-1] $stub$;
    `);
    for (const file of (await readdir(migrations)).filter(name=>name.endsWith('.sql')).sort()) {
      await db.exec(await readFile(new URL(file,migrations),'utf8'));
    }
    const {rows:unprotectedPublicTables} = await db.query(`
      select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind in ('r','p') and not c.relrowsecurity
    `);
    assert.deepEqual(unprotectedPublicTables,[],'Every app table exposed through Supabase must enable RLS.');
    const {rows:privateSchemaAccess} = await db.query(`
      select role_name from (values ('anon'),('authenticated')) roles(role_name)
      where has_schema_privilege(role_name,'stayinko_private','USAGE')
        or has_schema_privilege(role_name,'stayinko_private','CREATE')
    `);
    assert.deepEqual(privateSchemaAccess,[],'API roles must not access the private schema directly.');
    const {rows:publicSchemaAccess} = await db.query(`
      select role_name from (values ('anon'),('authenticated')) roles(role_name)
      where has_schema_privilege(role_name,'public','CREATE')
    `);
    assert.deepEqual(publicSchemaAccess,[],'API roles must not create objects in the public schema.');

    await db.query('insert into auth.users(id) values($1),($2),($3)',[host,guest,outsider]);
    await db.query('insert into stayinko_private.help_operators(user_id) values($1)',[host]);

    async function setActor(id) {
      await db.exec(id ? 'set role authenticated' : 'set role anon');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id || '']);
    }

    const photos = ['approve.jpg','reject.png','video.mp4','mislabeled.mov'].map(name=>guest+'/'+name);
    await db.exec(`
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated;
      grant select on storage.objects to authenticated;
    `);
    for (const [index,path] of photos.entries()) {
      const mime = ['image/jpeg','image/png','video/mp4','image/jpeg'][index];
      await db.query("insert into storage.objects(bucket_id,name,metadata) values('community-media',$1,jsonb_build_object('mimetype',$2::text))",[path,mime]);
    }
    const visibleMedia = async () => (await db.query(
      'select name from storage.objects where name=any($1) order by name',[photos],
    )).rows.map(row=>row.name);
    await setActor(guest);
    const media = photos.map((path,index)=>({path,type:['image/jpeg','image/png','video/mp4','video/quicktime'][index]}));
    const photoPost = (await db.query(
      "insert into public.community_posts(body,media) values('Photo review test',$1::jsonb) returning id",
      [JSON.stringify(media)],
    )).rows[0].id;
    assert.equal((await visibleMedia()).length,4);
    assert.equal((await db.query('select * from public.my_community_photo_reviews($1)',[[photoPost]])).rows.length,4);
    await setActor(outsider);
    assert.deepEqual(await visibleMedia(),[]);
    await assert.rejects(db.query('select * from public.operator_community_photo_queue()'),{code:'42501'});
    await assert.rejects(db.query('select public.operator_decide_community_photo($1,true)',[photos[0]]),{code:'42501'});
    await setActor(host);
    assert.equal((await visibleMedia()).length,4);
    assert.equal((await db.query('select * from public.operator_community_photo_queue()')).rows.length,4);
    for (const [index,approval] of [[0,true],[1,false]]) {
      const decision = await db.query('select public.operator_decide_community_photo($1,$2) as changed',[photos[index],approval]);
      assert.equal(decision.rows[0].changed,true);
    }
    assert.equal((await db.query('select public.operator_decide_community_photo($1,true) as changed',[photos[1]])).rows[0].changed,false);
    const readPhotoAudit = () => db.query(
      "select * from public.operator_activity_log('community_photo_review')",
    );
    const {rows:photoAudit} = await readPhotoAudit();
    assert.deepEqual(photoAudit.map(row=>row.outcome).sort(),['approved','rejected']);
    assert.equal(new Set(photoAudit.map(row=>row.reference_id)).size,2);
    assert(photoAudit.every(row=>row.operator_id===host && row.occurred_at));
    await setActor(outsider);
    await assert.rejects(readPhotoAudit(),{code:'42501'});
    assert.deepEqual(await visibleMedia(),[photos[0]]);
    await setActor(guest);
    assert.equal((await visibleMedia()).length,4);
    const newPhoto = guest+'/new-photo.jpg';
    await db.exec('reset role');
    await db.query("insert into storage.objects(bucket_id,name) values('community-media',$1)",[newPhoto]);
    const editedMedia = JSON.stringify([{path:newPhoto,type:'image/jpeg'}]);
    await setActor(outsider);
    const forbiddenPhotoEdit = await db.query('update public.community_posts set media=$1::jsonb where id=$2 returning id',[editedMedia,photoPost]);
    assert.equal(forbiddenPhotoEdit.rows.length,0);
    await setActor(guest);
    const photoEdit = await db.query('update public.community_posts set media=$1::jsonb where id=$2 returning id',[editedMedia,photoPost]);
    assert.equal(photoEdit.rows.length,1);
    assert.deepEqual((await db.query('select * from public.my_community_photo_reviews($1)',[[photoPost]])).rows,
      [{path:newPhoto,status:'pending'}]);
    await setActor(outsider);
    assert.equal((await db.query('select name from storage.objects where name=$1',[newPhoto])).rows.length,0);
    await setActor(host);
    assert.equal((await db.query('select public.operator_decide_community_photo($1,true) as changed',[newPhoto])).rows[0].changed,true);
    await setActor(outsider);
    assert.equal((await db.query('select name from storage.objects where name=$1',[newPhoto])).rows.length,1);
    await setActor(guest);
    await db.query('delete from public.community_posts where id=$1',[photoPost]);
    const typedDetails = JSON.stringify({kind:'looking',neighborhood:'Sinchon',moveIn:'2027-01-01',months:3,budget:650000});
    const insertTyped = category => db.query(
      "insert into public.community_posts(category,body,area,region,post_details) values($1,'Housing example','Sinchon','Seoul',$2::jsonb) returning id",
      [category,typedDetails],
    );
    await assert.rejects(insertTyped('General'),{code:'23514'});
    const typedPost = (await insertTyped('Places to stay')).rows[0].id;
    await setActor(null);
    const foundTypedPost = (await db.query("select id,post_details from public.search_community_feed('Sinchon')")).rows;
    assert.deepEqual(foundTypedPost,[{id:typedPost,post_details:JSON.parse(typedDetails)}]);
    await setActor(guest);
    await db.query('delete from public.community_posts where id=$1',[typedPost]);

    const kindsAuthor = '44444444-4444-4444-8444-444444444444';
    await db.exec('reset role');
    await db.query('insert into auth.users(id,email_confirmed_at) values($1,now())',[kindsAuthor]);
    await setActor(kindsAuthor);
    const kindsCases = [
      ['Questions & help',{kind:'offer',service:'tutoring',hourly_price:20000,regions:['Seoul'],languages:['English']}],
      ['Destinations',{kind:'travel',region:'Busan'}],
      ['Food',{kind:'food',place_name:'Station cafe',region:'Seoul'}],
      ['General',{kind:'language',my_language:'Korean',want_language:'English'}],
      ['General',{kind:'beauty',service_type:'nail',region:'Gwangju'}],
    ];
    const writeKind = (category,details) => db.query(
      "insert into public.community_posts(category,body,post_details) values($1,'Kind verification fixture',$2) returning id,sponsored",
      [category,JSON.stringify(details)],
    );
    const simpleAuthor = '44444444-4444-4444-8444-444444444445';
    await db.exec('reset role');
    await db.query('insert into auth.users(id) values($1)',[simpleAuthor]);
    await setActor(simpleAuthor);
    for (const [category,{kind}] of kindsCases.filter(([,details])=>['travel','food','language'].includes(details.kind))) {
      const {rows:[simple]} = await writeKind(category,{kind});
      await db.query('delete from public.community_posts where id=$1',[simple.id]);
      await assert.rejects(writeKind(category,{kind,region:'   '}),{code:'23514'});
      await assert.rejects(writeKind(category,{kind,region:42}),{code:'23514'});
    }
    await setActor(kindsAuthor);
    for (const details of [
      {kind:'request',service:'translate',region:'Online'},
      {kind:'offer',service:'tutoring',region:'Seoul'},
    ]) {
      const {rows:[simpleHelp]} = await writeKind('Questions & help',details);
      await db.query('delete from public.community_posts where id=$1',[simpleHelp.id]);
    }
    for (const details of [
      {kind:'request',region:'Seoul'},
      {kind:'request',service:'translate'},
      {kind:'request',service:'translate',region:'   '},
      {kind:'request',service:'translate',region:'Seoul',date:'20-01-2027'},
      {kind:'request',service:'translate',region:'Seoul',language:'  '},
      {kind:'request',service:'translate',region:'Seoul',language:42},
      {kind:'request',service:'translate',region:'Seoul',budget:-1},
      {kind:'request',service:'translate',region:'Seoul',budget:'30000'},
      {kind:'offer',region:'Seoul'},
      {kind:'offer',service:'tutoring'},
      {kind:'offer',service:'tutoring',region:'   '},
      {kind:'offer',service:'tutoring',region:'Seoul',hourly_price:0},
      {kind:'offer',service:'tutoring',region:'Seoul',hourly_price:'20000'},
      {kind:'offer',service:'tutoring',region:'Seoul',languages:['  ']},
      {kind:'offer',service:'tutoring',region:'Seoul',days:'  '},
      {kind:'offer',service:'tutoring',region:'Seoul',days:42},
      {kind:'offer',service:'tutoring',region:'Seoul',regions:[]},
    ]) await assert.rejects(writeKind('Questions & help',details),{code:'23514'});
    const kindIds = new Map();
    for (const [category,details] of kindsCases) {
      if (!['travel','food','language','offer'].includes(details.kind)) {
        for (const field of Object.keys(details).filter(key=>key!=='kind')) {
          const missing = {...details};
          delete missing[field];
          await assert.rejects(writeKind(category,missing),{code:'23514'});
        }
      }
      const {rows:[row]} = await writeKind(category,details);
      assert.equal(row.sponsored,false);
      kindIds.set(details.kind,row.id);
    }
    for (const invalid of [
      {regions:[]},{regions:[['Seoul']]},{regions:[42]},{languages:['  ']},{hourly_price:0},{hourly_price:'20000'},
    ]) await assert.rejects(writeKind('Questions & help',{...kindsCases[0][1],...invalid}),{code:'23514'});
    await assert.rejects(writeKind('General',{kind:'beauty',service_type:'other',region:'Seoul'}),{code:'23514'});
    await assert.rejects(db.query('update public.community_posts set sponsored=true where id=$1',[kindIds.get('food')]),{code:'42501'});
    await db.exec('reset role');
    await assert.rejects(db.query('update public.community_posts set sponsored=true where id=$1',[kindIds.get('travel')]),{code:'23514'});
    await db.query('update public.community_posts set sponsored=true where id=$1',[kindIds.get('food')]);
    await setActor(null);
    const searchKinds = async (category,term='Kind verification fixture') => (await db.query(
      'select id,sponsored from public.search_community_feed($1,$2)',[term,category],
    )).rows;
    for (const [kind,id] of kindIds) {
      assert.deepEqual(await searchKinds(kind==='offer' ? 'help-offered' : kind),[{id,sponsored:kind==='food'}]);
    }
    assert.equal((await searchKinds('all')).length,5);
    assert.equal((await searchKinds('life')).length,4);
    assert.deepEqual(await searchKinds('help'),[]);
    assert.deepEqual(await searchKinds('food',''),[{id:kindIds.get('food'),sponsored:true}]);
    assert.equal((await db.query("select id from public.search_community_feed('Kind verification fixture')")).rows.length,5);
    assert.equal((await db.query("select id from public.search_community_feed('')")).rows.length,0);
    await db.exec('reset role');
    await db.query('delete from auth.users where id=$1',[kindsAuthor]);

    await setActor(guest);
    await assert.rejects(writeKind(...kindsCases[0]),{code:'PT403'});
    for (const text of ['010-1234-5678','WhatsApp: test','https://open.kakao.com/o/test','+1 415 555 2671']) {
      await assert.rejects(db.query("insert into public.community_posts(body) values($1)",[text]),{code:'PT422'});
    }
    // 보안 점검(039000): 제목·이메일·전각·한글 숫자·메신저·외부 링크·선입금
    // 요구와 댓글·첨부 파일 이름까지 막고, 경고 문장은 허용한다.
    for (const text of ['０１０-１２３４-５６７８','공일공 일이삼사 오육칠팔','mail me at a@example.com',
      '카톡 아이디 abc','telegram @abc','see example.com/room','계약금 먼저 보내주세요']) {
      await assert.rejects(db.query("insert into public.community_posts(body) values($1)",[text]),{code:'PT422'});
    }
    await assert.rejects(db.query(
      "insert into public.community_posts(subject,body) values('010-1234-5678','Room')",
    ),{code:'PT422'});
    await assert.rejects(db.query(
      "insert into public.community_posts(body,media) values('Room',$1::jsonb)",
      [JSON.stringify([{path:guest+'/photo.jpg',type:'image/jpeg',name:'010-1234-5678.jpg'}])],
    ),{code:'PT422'});
    await assert.rejects(db.query(
      "insert into public.community_replies(post_id,body) values($1,'카톡으로 연락주세요')",[photoPost],
    ),{code:'PT422'});
    await db.exec('reset role');
    assert.equal((await db.query(
      "select stayinko_private.has_blocked_public_content('선입금을 요구하는 사람은 신고하세요') as blocked",
    )).rows[0].blocked,null);
    assert.deepEqual((await db.query(
      "select public,file_size_limit::int as file_size_limit from storage.buckets where id='housing-documents'",
    )).rows,[{public:false,file_size_limit:8388608}]);
    // 039000은 두 번 적용해도 같은 상태다.
    await db.exec(await readFile(
      new URL('20261213039000_security_contact_guard.sql',migrations),'utf8'));
    await setActor(guest);
    await assert.rejects(db.query(
      "insert into public.community_posts(body) values('010-1234-5678')",
    ),{code:'PT422'});
    const modernRequest = (await writeKind('Questions & help',{
      kind:'request',service:'moving',date:'2027-01-20',region:'Seoul',language:'English',budget:30000,
    })).rows[0].id;
    await db.query('delete from public.community_posts where id=$1',[modernRequest]);
    const roomAuthor = '55555555-5555-4555-8555-555555555555';
    await db.exec('reset role');
    await db.query('insert into auth.users(id) values($1)',[roomAuthor]);
    await setActor(roomAuthor);
    const roomDetails = {kind:'room',neighborhood:'Sinchon',rent:500000,deposit:1000000,
      available:'2027-01-20',min_months:2,room_type:'studio',status:'available'};
    const roomPhotos = Array.from({length:10},(_,index)=>({path:roomAuthor+'/'+index+'.jpg',type:'image/jpeg'}));
    const createRoom = media => db.query(
      "insert into public.community_posts(category,body,post_details,media) values('Places to stay','Photo order fixture',$1,$2) returning id,edited_at",
      [JSON.stringify(roomDetails),JSON.stringify(media)],
    );
    await assert.rejects(createRoom([...roomPhotos,{path:roomAuthor+'/extra.jpg',type:'image/jpeg'}]),{code:'23514'});
    await assert.rejects(createRoom([{path:roomAuthor+'/anim.gif',type:'image/gif'}]),{code:'PT422'});
    const roomVideo = (await createRoom([{path:roomAuthor+'/video.mp4',type:'video/mp4'}])).rows[0];
    await db.query('delete from public.community_posts where id=$1',[roomVideo.id]);
    const {rows:[room]} = await createRoom(roomPhotos);
    assert.equal(room.edited_at,null);
    // 기획 v2: 방 글은 증빙 확인 전 비공개다.
    const roomStatus = async () => (await db.query(
      'select status,review_note from public.my_room_post_review_statuses($1)',[[room.id]],
    )).rows[0];
    assert.deepEqual(await roomStatus(),{status:'evidence_needed',review_note:null});
    await setActor(null);
    assert.deepEqual((await db.query("select id from public.search_community_feed('Photo order fixture','housing')")).rows,[]);
    await setActor(outsider);
    assert.equal((await db.query('select id from public.community_posts where id=$1',[room.id])).rows.length,0);
    await assert.rejects(db.query('select * from public.operator_room_post_reviews()'),{code:'42501'});
    const roomEvidence = roomAuthor+'/lease.pdf';
    await assert.rejects(
      db.query('select public.submit_room_post_review($1,$2,$3,true)',[room.id,roomEvidence,'lease']),
      {code:'42501'},
    );
    await setActor(roomAuthor);
    await assert.rejects(
      db.query('select public.submit_room_post_review($1,$2,$3,false)',[room.id,roomEvidence,'lease']),
      {code:'PT422'},
    );
    await assert.rejects(
      db.query('select public.submit_room_post_review($1,$2,$3,true)',[room.id,roomEvidence,'lease']),
      {code:'22023'},
    );
    await db.exec('reset role');
    await db.query("insert into storage.objects(bucket_id,name) values('housing-documents',$1)",[roomEvidence]);
    await setActor(roomAuthor);
    await db.query('select public.submit_room_post_review($1,$2,$3,true)',[room.id,roomEvidence,'lease']);
    assert.deepEqual(await roomStatus(),{status:'pending',review_note:null});
    await setActor(outsider);
    assert.equal((await db.query('select name from storage.objects where name=$1',[roomEvidence])).rows.length,0);
    await assert.rejects(
      db.query('select public.operator_decide_room_post_review($1,$2,$3,true)',[room.id,roomEvidence,'x']),
      {code:'42501'},
    );
    await setActor(host);
    assert.equal((await db.query('select name from storage.objects where name=$1',[roomEvidence])).rows.length,1);
    const roomRevision = async () => (await db.query(
      'select revision from public.operator_room_post_reviews() where id=$1',[room.id],
    )).rows[0]?.revision;
    await assert.rejects(
      db.query('select public.operator_decide_room_post_review($1,$2,$3,false,$4)',
        [room.id,roomEvidence,await roomRevision(),'no']),
      {code:'22023'},
    );
    assert.equal((await db.query(
      'select public.operator_decide_room_post_review($1,$2,$3,false,$4) ok',
      [room.id,roomEvidence,await roomRevision(),'Please attach a clearer lease document.'],
    )).rows[0].ok,true);
    await setActor(roomAuthor);
    assert.deepEqual(await roomStatus(),
      {status:'rejected',review_note:'Please attach a clearer lease document.'});
    await setActor(null);
    assert.deepEqual((await db.query("select id from public.search_community_feed('Photo order fixture','housing')")).rows,[]);
    await setActor(roomAuthor);
    await db.query('select public.submit_room_post_review($1,$2,$3,true)',[room.id,roomEvidence,'lease']);
    await setActor(host);
    assert.equal((await db.query(
      'select public.operator_decide_room_post_review($1,$2,$3,true) ok',
      [room.id,roomEvidence,await roomRevision()],
    )).rows[0].ok,true);
    assert.deepEqual((await db.query(
      "select outcome from public.operator_activity_log('room_post_review') where reference_id=$1",
      [room.id],
    )).rows.map(row=>row.outcome).sort(),['approved','rejected']);
    await setActor(roomAuthor);
    assert.deepEqual(await roomStatus(),{status:'approved',review_note:null});
    const reversed = roomPhotos.slice().reverse();
    const editRoom = (status,overrides={}) => db.query(
      'update public.community_posts set post_details=$1,media=$2 where id=$3 returning edited_at,media',
      [JSON.stringify({...roomDetails,status,...overrides}),JSON.stringify(reversed),room.id],
    );
    const {rows:[reserved]} = await editRoom('reserved');
    assert(reserved.edited_at);
    assert.deepEqual(reserved.media,reversed);
    await setActor(null);
    assert.deepEqual((await db.query("select id from public.search_community_feed('Photo order fixture','housing')")).rows,[{id:room.id}]);
    // 월세가 바뀌면 다시 확인 대기 상태가 되고 공개 목록에서 빠진다.
    await setActor(roomAuthor);
    await editRoom('reserved',{rent:550000});
    assert.equal((await roomStatus()).status,'pending');
    await setActor(null);
    assert.deepEqual((await db.query("select id from public.search_community_feed('Photo order fixture','housing')")).rows,[]);
    await setActor(roomAuthor);
    await db.query('select public.submit_room_post_review($1,$2,$3,true)',[room.id,roomEvidence,'lease']);
    await setActor(host);
    assert.equal((await db.query(
      'select public.operator_decide_room_post_review($1,$2,$3,true) ok',
      [room.id,roomEvidence,await roomRevision()],
    )).rows[0].ok,true);
    await setActor(roomAuthor);
    await editRoom('taken',{rent:550000});
    assert.deepEqual((await db.query("select id from public.search_community_feed('Photo order fixture')")).rows,[]);
    assert.equal((await db.query('select id from public.community_posts where id=$1',[room.id])).rows.length,1);
    await db.query('delete from public.community_posts where id=$1',[room.id]);
    await db.exec('reset role');
    await db.query('delete from auth.users where id=$1',[roomAuthor]);


    await setActor(null);
    const help = async consent => (await db.query(
      "select public.submit_help_request('airport','Seoul',(now() at time zone 'Asia/Seoul')::date,'qa@example.test',$1) id",
      [consent],
    )).rows[0].id;
    await assert.rejects(help(false),{code:'22023'});
    const helpId = await help(true);
    assert.equal((await db.query('select public.help_request_status($1) status',[helpId])).rows[0].status,'requested');
    await assert.rejects(db.query('select * from public.operator_help_requests()'),{code:'42501'});

    await setActor(host);
    const listing = (await db.query(
      "insert into public.housing_listings(name,city,type,price,deposit,short_stay,description) values('QA home','Seoul','studio',500000,0,true,'QA fixture') returning id",
    )).rows[0].id;
    assert.equal((await db.query('select public.advance_help_request($1,$2) ok',[helpId,'requested'])).rows[0].ok,true);
    await setActor(guest);
    assert.equal((await db.query('update public.housing_listings set price=1 where id=$1 returning id',[listing])).rows.length,0);
    assert.equal((await db.query('select id from public.housing_listings where id=$1',[listing])).rows.length,0);
    await assert.rejects(db.query('select public.start_listing_conversation($1)',[listing]),{code:'22023'});
    await assert.rejects(db.query(
      "select public.request_listing_reservation($1,(now() at time zone 'Asia/Seoul')::date+4,(now() at time zone 'Asia/Seoul')::date+8)",
      [listing],
    ),{code:'22023'});
    await assert.rejects(db.query('select * from public.operator_housing_reviews()'),{code:'42501'});
    await assert.rejects(db.query('select public.approve_housing_listing($1,$2,$3)',[listing,'unavailable','unavailable']),{code:'42501'});
    const evidence = host+'/qa-document';
    await assert.rejects(db.query('select public.submit_housing_review($1,$2,$3)',[listing,evidence,'QA-123']),{code:'42501'});
    await db.exec('reset role');
    await db.query("insert into storage.objects(bucket_id,name) values('housing-documents',$1)",[evidence]);
    await setActor(host);
    await db.query('select public.submit_housing_review($1,$2,$3)',[listing,evidence,'QA-123']);
    const revision = async () => (await db.query('select revision from public.operator_housing_reviews() where id=$1',[listing])).rows[0].revision;
    const approve = async revisionId => (await db.query('select public.approve_housing_listing($1,$2,$3) ok',[listing,evidence,revisionId])).rows[0].ok;

    await setActor(host);
    await assert.rejects(db.query('update public.housing_listings set published=true where id=$1',[listing]),{code:'42501'});
    assert.equal(await approve(await revision()),true);
    await db.query('update public.housing_listings set price=550000 where id=$1',[listing]);
    const previousRevision = await revision();
    await db.query('update public.housing_listings set price=560000 where id=$1',[listing]);
    assert.equal(await approve(previousRevision),false);
    assert.equal((await db.query('select published from public.housing_listings where id=$1',[listing])).rows[0].published,false);
    assert.equal(await approve(await revision()),true);
    await setActor(guest);
    const thread = (await db.query('select public.start_listing_conversation($1) id',[listing])).rows[0].id;
    const booking = async () => (await db.query(
      "select public.request_listing_reservation($1,(now() at time zone 'Asia/Seoul')::date+4,(now() at time zone 'Asia/Seoul')::date+8) id",
      [listing],
    )).rows[0].id;
    const reservation = await booking();
    assert.equal(await booking(),reservation);
    await db.query("insert into public.listing_messages(conversation_id,body) values($1,'QA message')",[thread]);

    await setActor(outsider);
    assert.equal((await db.query('select id from public.listing_messages where conversation_id=$1',[thread])).rows.length,0);
    assert.equal((await db.query('select id from public.listing_reservations where id=$1',[reservation])).rows.length,0);
    await assert.rejects(db.query("insert into public.listing_messages(conversation_id,body) values($1,'Unauthorized')",[thread]),{code:'42501'});
    await assert.rejects(db.query('select * from public.operator_content_reports()'),{code:'42501'});

    await setActor(host);
    assert.equal((await db.query('select count(*)::int total from public.member_alerts')).rows[0].total,2);
    assert.equal((await db.query("select public.change_listing_reservation($1,'accepted') ok",[reservation])).rows[0].ok,true);
    await db.query('select public.set_listing_message_block($1,true)',[thread]);

    await setActor(guest);
    assert.equal((await db.query('select status from public.listing_reservations where id=$1',[reservation])).rows[0].status,'accepted');
    await assert.rejects(db.query("insert into public.listing_messages(conversation_id,body) values($1,'Blocked')",[thread]),{code:'42501'});
    assert.equal((await db.query("select count(*)::int total from public.member_alerts where kind='reservation_accepted'")).rows[0].total,1);
    const reportedPost = (await db.query(
      "insert into public.community_posts(body) values('Original content') returning id",
    )).rows[0].id;
    await setActor(host);
    const report = async () => (await db.query(
      "select public.submit_content_report('post',$1,'spam') ok",[reportedPost],
    )).rows[0].ok;
    assert.equal(await report(),true);
    assert.equal(await report(),false);
    const reportId = (await db.query('select id from public.operator_content_reports() where target_id=$1',[reportedPost])).rows[0].id;
    await setActor(guest);
    await db.query("update public.community_posts set body='Edited content' where id=$1",[reportedPost]);
    await assert.rejects(db.query("select public.decide_content_report($1,'hidden')",[reportId]),{code:'42501'});
    await setActor(host);
    assert.equal((await db.query("select public.decide_content_report($1,'hidden') ok",[reportId])).rows[0].ok,true);
    const audit = (await db.query('select original,decision,reviewed_at from public.operator_content_reports() where id=$1',[reportId])).rows[0];
    assert.equal(audit.original.body,'Original content');
    assert.equal(audit.decision,'hidden');
    assert.ok(audit.reviewed_at);
    await setActor(null);
    assert.equal((await db.query('select id from public.community_posts where id=$1',[reportedPost])).rows.length,0);
    await setActor(guest);
    const challenge = (await db.query(
      "insert into public.challenges(title,daily_goal,starts_on,ends_on) values('Daily walk','Walk for 10 minutes',(now() at time zone 'Asia/Seoul')::date,(now() at time zone 'Asia/Seoul')::date) returning id",
    )).rows[0].id;
    const checkIn = () => db.query("select public.record_challenge_checkin($1,'Completed my walk') ok",[challenge]);
    await assert.rejects(checkIn(),{code:'42501'});
    await db.query('select public.set_challenge_participation($1,true)',[challenge]);
    assert.equal((await checkIn()).rows[0].ok,true);
    assert.equal((await checkIn()).rows[0].ok,false);
    await db.query('select public.set_challenge_participation($1,false)',[challenge]);
    await assert.rejects(checkIn(),{code:'42501'});
    await setActor(outsider);
    assert.equal((await db.query('select note from public.challenge_checkins where challenge_id=$1',[challenge])).rows.length,0);
    await setActor(guest);
    const request = async requested => (await db.query(
      'select public.set_account_deletion_request($1) requested_at',[requested],
    )).rows[0].requested_at;
    const requestedAt = await request(true);
    assert.ok(requestedAt);
    assert.deepEqual(await request(true),requestedAt);
    await assert.rejects(db.query('select * from public.operator_account_deletion_requests()'),{code:'42501'});
    await setActor(outsider);
    assert.equal((await db.query('select public.account_deletion_request() requested_at')).rows[0].requested_at,null);
    await setActor(host);
    assert.ok((await db.query('select member_id from public.operator_account_deletion_requests()')).rows.some(row=>row.member_id===guest));
    await setActor(guest);
    assert.equal(await request(false),null);
    const retained = (await db.query('select public.set_account_deletion_request(true)::text requested_at')).rows[0].requested_at;
    await setActor(host);
    assert.equal((await db.query(
      'select public.operator_complete_account_deletion($1,$2) outcome',[guest,retained],
    )).rows[0].outcome,'retained_records');
    await setActor(outsider);
    const deletable = (await db.query(
      'select public.set_account_deletion_request(true)::text requested_at',
    )).rows[0].requested_at;
    const processDeletion = id => db.query(
      'select public.operator_complete_account_deletion($1,$2) outcome',[id,deletable],
    );
    await assert.rejects(processDeletion(outsider),{code:'42501'});
    await setActor(host);
    assert.equal((await db.query(
      'select public.operator_complete_account_deletion($1,$2) outcome',[host,deletable],
    )).rows[0].outcome,'request_unavailable');
    assert.equal((await processDeletion(outsider)).rows[0].outcome,'completed');
    assert.equal((await processDeletion(outsider)).rows[0].outcome,'request_unavailable');
    await db.exec('reset role');
    assert.equal((await db.query('select id from auth.users where id=$1',[outsider])).rows.length,0);
    assert.equal((await db.query('select operator_id from stayinko_private.account_deletion_audit')).rows[0].operator_id,host);
    await setActor(host);
    await db.query("insert into public.member_profiles(nickname,bio) values('Seoul_Guest','Private biography')");
    await setActor(guest);
    assert.equal((await db.query("select nickname from public.member_profiles where nickname='Seoul_Guest'")).rows.length,0);
    const nicknameAvailable = async value => (await db.query(
      'select public.profile_nickname_available($1) as available',[value],
    )).rows[0].available;
    assert.equal(await nicknameAvailable(' seoul_guest '),false);
    assert.equal(await nicknameAvailable('UnusedNick'),true);
    assert.equal(await nicknameAvailable('invalid nickname'),false);
    await setActor(null);
    await assert.rejects(nicknameAvailable('Seoul_Guest'),{code:'42501'});
    await setActor(guest);
    await assert.rejects(db.query("insert into public.member_profiles(nickname) values('seoul_guest')"),{code:'23505'});
    await setActor(host);
    assert.equal(await nicknameAvailable('seoul_guest'),true);
    await db.query("update public.member_profiles set visibility='members' where nickname='Seoul_Guest'");
    await setActor(null);
    assert.equal((await db.query("select nickname from public.member_profiles where nickname='Seoul_Guest'")).rows.length,0);
    await setActor(guest);
    assert.equal((await db.query("select nickname from public.member_profiles where nickname='Seoul_Guest'")).rows.length,1);
    assert.equal((await db.query("update public.member_profiles set bio='Unauthorized' where nickname='Seoul_Guest' returning nickname")).rows.length,0);
    await db.query("insert into public.member_profiles(nickname,visibility) values('GuestFollower','members')");
    const follow = async enabled => db.query('select public.set_member_follow($1,$2)',[host,enabled]);
    await follow(true);
    await follow(true);
    assert.deepEqual((await db.query('select nickname from public.my_member_connections(false)')).rows,[{nickname:'Seoul_Guest'}]);
    await setActor(host);
    assert.deepEqual((await db.query('select nickname from public.my_member_connections(true)')).rows,[{nickname:'GuestFollower'}]);
    await db.query("update public.member_profiles set visibility='private' where nickname='Seoul_Guest'");
    await setActor(guest);
    assert.equal((await db.query('select nickname from public.my_member_connections(false)')).rows.length,0);
    await follow(false);
    await assert.rejects(follow(true),{code:'42501'});
    await setActor(host);
    await db.query("update public.member_profiles set visibility='members' where nickname='Seoul_Guest'");
    const feedPost = (await db.query(
      "insert into public.community_posts(body) values('Visible author post') returning id",
    )).rows[0].id;
    await setActor(guest);
    assert.equal((await db.query("select id from public.community_member_feed('following')")).rows.length,0);
    await follow(true);
    assert.deepEqual((await db.query("select id from public.community_member_feed('following')")).rows,[{id:feedPost}]);
    await db.query('select public.set_community_bookmark($1,true)',[feedPost]);
    await db.query('select public.set_community_bookmark($1,true)',[feedPost]);
    assert.deepEqual((await db.query("select id from public.community_member_feed('saved')")).rows,[{id:feedPost}]);
    await setActor(host);
    assert.equal((await db.query('select post_id from public.saved_community_posts')).rows.length,0);
    assert.equal((await db.query("select id from public.community_member_feed('saved')")).rows.length,0);
    await db.query("update public.member_profiles set visibility='private' where nickname='Seoul_Guest'");
    await setActor(guest);
    assert.equal((await db.query("select id from public.community_member_feed('following')")).rows.length,0);
    await db.query('select public.set_community_bookmark($1,false)',[feedPost]);
    assert.equal((await db.query("select id from public.community_member_feed('saved')")).rows.length,0);
    await db.query("update public.member_profiles set interests=array['Food'] where nickname='GuestFollower'");
    const foodPost = (await db.query(
      "insert into public.community_posts(category,body) values('Food','My favorite cafe') returning id",
    )).rows[0].id;
    await db.query("insert into public.community_posts(category,body) values('General','A trip note')");
    assert.deepEqual((await db.query("select id from public.community_member_feed('interests')")).rows,[{id:foodPost}]);
    await setActor(host);
    assert.equal((await db.query("select id from public.community_member_feed('interests')")).rows.length,0);
    await setActor(null);
    await assert.rejects(db.query("select id from public.community_member_feed('interests')"),{code:'42501'});
    await setActor(guest);
    const parentReply = (await db.query(
      "insert into public.community_replies(post_id,body) values($1,'Parent comment') returning id",[feedPost],
    )).rows[0].id;
    const anotherPost = (await db.query(
      "insert into public.community_posts(body) values('Another post') returning id",
    )).rows[0].id;
    await setActor(host);
    const replyTo = (post,parent) => db.query(
      "insert into public.community_replies(post_id,parent_id,body) values($1,$2,'Nested response') returning id",[post,parent],
    );
    const child = (await replyTo(feedPost,parentReply)).rows[0].id;
    await assert.rejects(replyTo(anotherPost,parentReply),{code:'22023'});
    await assert.rejects(replyTo(feedPost,child),{code:'22023'});
    await setActor(null);
    assert.deepEqual((await db.query(
      'select id from public.community_replies where post_id=$1 and parent_id=$2',[feedPost,parentReply],
    )).rows,[{id:child}]);
    await setActor(host);
    await db.query('delete from public.community_posts where id=$1',[feedPost]);
    assert.equal((await db.query('select id from public.community_replies where post_id=$1',[feedPost])).rows.length,0);
    await setActor(guest);
    const originalPost = (await db.query(
      "insert into public.community_posts(body) values('Original for sharing') returning id",
    )).rows[0].id;
    await setActor(host);
    const repost = (await db.query(
      "insert into public.community_posts(body,quote_id) values('',$1) returning id,is_repost",[originalPost],
    )).rows[0];
    assert.equal(repost.is_repost,true);
    await assert.rejects(db.query("insert into public.community_posts(body) values('')"),{code:'23514'});
    await assert.rejects(db.query(
      "insert into public.community_posts(body,quote_id) values('',$1)",[reportedPost],
    ),{code:'22023'});
    await setActor(guest);
    await db.query('delete from public.community_posts where id=$1',[originalPost]);
    await setActor(null);
    assert.deepEqual((await db.query('select quote_id,is_repost from public.community_posts where id=$1',[repost.id])).rows,[{quote_id:null,is_repost:true}]);
    const search = async (term,category=null,city=null,interest=null) => (await db.query(
      'select public.search_stayinko($1,$2,$3,$4,false) results',[term,category,city,interest],
    )).rows[0].results;
    assert.ok((await search('favorite cafe','Food')).posts.some(row=>row.id===foodPost));
    assert.equal((await search('favorite cafe','General')).posts.length,0);
    assert.equal((await search('favorite cafe','Food','Busan')).posts.length,0);
    assert.equal((await search('%')).posts.length,0);
    assert.ok((await search('Daily walk')).challenges.some(row=>row.id===challenge));
    assert.equal((await search('GuestFollower')).members.length,0);
    await setActor(host);
    const results = await search('GuestFollower',null,null,'Food');
    assert.deepEqual(results.members.map(row=>row.nickname),['GuestFollower']);
    assert.equal((await search('GuestFollower',null,null,'Culture')).members.length,0);
    await setActor(host);
    const meeting = (await db.query(
      "insert into public.meetups(title,description,city,admission) values('Seoul walking group','A weekend walk','Seoul','approval') returning id",
    )).rows[0].id;
    const openMeeting = (await db.query(
      "insert into public.meetups(title,description,city) values('Open coffee group','A friendly meetup','Busan') returning id",
    )).rows[0].id;
    await setActor(null);
    assert.deepEqual((await db.query("select id from public.search_meetups('walking','Seoul')")).rows,[{id:meeting}]);
    assert.equal((await db.query("select id from public.search_meetups('walking','Busan')")).rows.length,0);
    await setActor(guest);
    const membership = async (id,join) => (await db.query(
      'select public.set_meetup_membership($1,$2) status',[id,join],
    )).rows[0].status;
    assert.equal(await membership(meeting,true),'pending');
    assert.equal(await membership(meeting,true),'pending');
    assert.equal(await membership(openMeeting,true),'accepted');
    assert.equal(await membership(openMeeting,false),'none');
    await assert.rejects(db.query('select * from public.meetup_applications($1)',[meeting]),{code:'42501'});
    await setActor(host);
    const application = (await db.query('select member_id,nickname,requested_at::text from public.meetup_applications($1)',[meeting])).rows[0];
    assert.equal(application.nickname,'GuestFollower');
    const decide = () => db.query('select public.decide_meetup_application($1,$2,$3,true) ok',[meeting,guest,application.requested_at]);
    assert.equal((await decide()).rows[0].ok,true);
    assert.equal((await decide()).rows[0].ok,false);
    await setActor(guest);
    assert.equal(await membership(meeting,true),'accepted');
    const newcomer = '44444444-4444-4444-8444-444444444444';
    await db.exec('reset role');
    await db.query('insert into auth.users(id) values($1)',[newcomer]);
    const createEvent = () => db.query(
      "insert into public.meetup_events(meetup_id,title,venue,starts_at,capacity) values($1,'Coffee meetup','Cafe near station',now()+interval '2 days',1)",
      [openMeeting],
    );
    await setActor(guest);
    await assert.rejects(createEvent(),{code:'42501'});
    await setActor(host);
    await createEvent();
    const eventId = (await db.query('select id from public.meetup_event_schedule($1)',[openMeeting])).rows[0].id;
    const rsvp = async join => (await db.query('select public.set_meetup_rsvp($1,$2) status',[eventId,join])).rows[0].status;
    await setActor(newcomer);
    await db.query("insert into public.member_profiles(nickname) values('SecondGuest')");
    assert.equal((await db.query('select id from public.meetup_event_schedule($1)',[openMeeting])).rows.length,0);
    await assert.rejects(rsvp(true),{code:'42501'});
    await membership(openMeeting,true);
    await setActor(guest);
    await membership(openMeeting,true);
    assert.equal(await rsvp(true),'joined');
    assert.equal(await rsvp(true),'joined');
    await setActor(newcomer);
    assert.equal(await rsvp(true),'full');
    await setActor(guest);
    assert.equal(await rsvp(false),'cancelled');
    await setActor(newcomer);
    assert.equal(await rsvp(true),'joined');
    await membership(openMeeting,false);
    await setActor(host);
    assert.equal(Number((await db.query('select attending from public.meetup_event_schedule($1)',[openMeeting])).rows[0].attending),0);
    await setActor(guest);
    const message = (await db.query(
      "insert into public.meetup_board_posts(meetup_id,body) values($1,'Meet by the station') returning id",[openMeeting],
    )).rows[0].id;
    await setActor(newcomer);
    assert.equal((await db.query('select id from public.meetup_board_posts where id=$1',[message])).rows.length,0);
    await assert.rejects(db.query("insert into public.meetup_board_posts(meetup_id,body) values($1,'Unauthorized')",[openMeeting]),{code:'42501'});
    await membership(openMeeting,true);
    assert.equal((await db.query('select id from public.meetup_board_posts where id=$1',[message])).rows.length,1);
    assert.equal((await db.query("update public.meetup_board_posts set body='Edit by someone else' where id=$1 returning id",[message])).rows.length,0);
    assert.equal((await db.query('delete from public.meetup_board_posts where id=$1 returning id',[message])).rows.length,0);
    await setActor(host);
    assert.equal((await db.query('delete from public.meetup_board_posts where id=$1 returning id',[message])).rows.length,1);
    await setActor(guest);
    assert.equal(await rsvp(true),'joined');
    await setActor(host);
    assert.equal((await db.query('select nickname from public.organizer_event_roster($1)',[eventId])).rows[0].nickname,'GuestFollower');
    const finish = id => db.query('select public.record_meetup_attendance($1,array[$2]::uuid[]) ok',[eventId,id]);
    await assert.rejects(finish(guest),{code:'22023'});
    await db.exec('reset role');
    await db.query("update public.meetup_events set starts_at=now()-interval '2 hours' where id=$1",[eventId]);
    await setActor(host);
    await assert.rejects(finish(newcomer),{code:'22023'});
    assert.equal((await finish(guest)).rows[0].ok,true);
    assert.equal((await finish(guest)).rows[0].ok,false);
    await setActor(newcomer);
    const review = () => db.query("select public.review_meetup_event($1,5::smallint,'Great meetup')",[eventId]);
    await assert.rejects(review(),{code:'42501'});
    await setActor(guest);
    await review();
    await assert.rejects(review(),{code:'23505'});
    assert.equal((await db.query('select body from public.meetup_event_reviews where event_id=$1',[eventId])).rows[0].body,'Great meetup');
    await setActor(newcomer);
    assert.equal(await membership(meeting,true),'pending');
    await setActor(guest);
    const changeStaff = (meetup,member,enabled) => db.query(
      'select public.set_meetup_staff($1,$2,$3) ok',[meetup,member,enabled],
    );
    await assert.rejects(changeStaff(meeting,guest,true),{code:'42501'});
    await setActor(host);
    assert.equal((await changeStaff(meeting,newcomer,true)).rows[0].ok,false);
    assert.equal((await changeStaff(meeting,guest,true)).rows[0].ok,true);
    await setActor(guest);
    const pending = (await db.query('select member_id,requested_at::text from public.meetup_applications($1)',[meeting])).rows[0];
    assert.equal(pending.member_id,newcomer);
    assert.equal((await db.query(
      'select public.decide_meetup_application($1,$2,$3,true) ok',[meeting,newcomer,pending.requested_at],
    )).rows[0].ok,true);
    await db.query(
      "insert into public.meetup_events(meetup_id,title,venue,starts_at,capacity) values($1,'Staff event','Meeting room',now()+interval '3 days',2)",
      [meeting],
    );
    await assert.rejects(createEvent(),{code:'42501'});
    await assert.rejects(changeStaff(meeting,newcomer,true),{code:'42501'});
    await setActor(host);
    assert.equal((await changeStaff(meeting,guest,false)).rows[0].ok,true);
    await setActor(guest);
    await assert.rejects(db.query('select * from public.meetup_applications($1)',[meeting]),{code:'42501'});
    const cover = host+'/55555555-5555-4555-8555-555555555555';
    const setCover = (previous,next) => db.query(
      'select public.set_meetup_cover($1,$2,$3) ok',[meeting,previous,next],
    );
    await assert.rejects(setCover(null,cover),{code:'42501'});
    await setActor(host);
    await assert.rejects(setCover(null,cover),{code:'22023'});
    await db.exec('reset role');
    await db.query("insert into storage.objects(bucket_id,name) values('meetup-covers',$1)",[cover]);
    await setActor(host);
    assert.equal((await setCover(null,cover)).rows[0].ok,true);
    assert.equal((await setCover(null,null)).rows[0].ok,false);
    await setActor(null);
    assert.equal((await db.query('select cover_path from public.meetups where id=$1',[meeting])).rows[0].cover_path,cover);
    await setActor(host);
    assert.equal((await setCover(cover,null)).rows[0].ok,true);
    await setActor(guest);
    assert.equal((await db.query('select challenge_id from public.challenge_badges where challenge_id=$1',[challenge])).rows.length,1);
    const photoChallenge = (await db.query(
      "insert into public.challenges(title,daily_goal,starts_on,ends_on) values('Photo walk','Take one picture',(now() at time zone 'Asia/Seoul')::date,(now() at time zone 'Asia/Seoul')::date) returning id",
    )).rows[0].id;
    const photo = guest+'/proof';
    const verifyPhoto = path => db.query("select public.record_challenge_photo($1,'',$2) ok",[photoChallenge,path]);
    await assert.rejects(verifyPhoto(photo),{code:'42501'});
    await db.query('select public.set_challenge_participation($1,true)',[photoChallenge]);
    await assert.rejects(verifyPhoto(photo),{code:'22023'});
    await db.exec('reset role');
    await db.query("insert into storage.objects(bucket_id,name) values('challenge-photos',$1),('challenge-photos',$2)",[photo,host+'/proof']);
    await setActor(guest);
    await assert.rejects(verifyPhoto(host+'/proof'),{code:'22023'});
    assert.equal((await verifyPhoto(photo)).rows[0].ok,true);
    assert.equal((await verifyPhoto(photo)).rows[0].ok,false);
    assert.equal((await db.query('select photo_path from public.challenge_checkins where challenge_id=$1',[photoChallenge])).rows[0].photo_path,photo);
    assert.equal((await db.query('select challenge_id from public.challenge_badges where challenge_id=$1',[photoChallenge])).rows.length,1);
    const challengeProgress = async id => (await db.query(
      'select * from public.my_challenge_progress($1)',[[id]],
    )).rows;
    assert.deepEqual(await challengeProgress(photoChallenge),[{
      challenge_id:photoChallenge,active:true,days_completed:1,total_days:1,streak_days:1,
      checked_in_today:true,has_badge:true,latest_photo_path:photo,
    }]);
    await setActor(null);
    await assert.rejects(challengeProgress(photoChallenge),{code:'42501'});
    await db.exec('reset role');
    const streakChallenge = (await db.query(`
      insert into public.challenges(creator_id,title,daily_goal,starts_on,ends_on)
      select $1,'Streak example','Walk',today-5,today+2
      from (select (now() at time zone 'Asia/Seoul')::date today) clock returning id
    `,[guest])).rows[0].id;
    await db.query('insert into public.challenge_participants(challenge_id,member_id) values($1,$2)',[streakChallenge,guest]);
    await db.query(`
      insert into public.challenge_checkins(challenge_id,member_id,checked_on,note)
      select $1,$2,(now() at time zone 'Asia/Seoul')::date-offset_days,'Walked'
      from (values (1),(2),(4)) dates(offset_days)
    `,[streakChallenge,guest]);
    await setActor(guest);
    assert.deepEqual(await challengeProgress(streakChallenge),[{
      challenge_id:streakChallenge,active:true,days_completed:3,total_days:8,streak_days:2,
      checked_in_today:false,has_badge:false,latest_photo_path:null,
    }]);
    await setActor(host);
    assert.deepEqual(await challengeProgress(photoChallenge),[]);
    assert.deepEqual(await challengeProgress(streakChallenge),[]);
    assert.equal((await db.query('select challenge_id from public.challenge_badges where challenge_id=$1',[photoChallenge])).rows.length,0);
    assert.equal((await db.query('select photo_path from public.challenge_checkins where challenge_id=$1',[photoChallenge])).rows.length,0);
    const activity = async () => (await db.query('select public.my_stayinko_activity() data')).rows[0].data;
    await setActor(guest);
    const guestActivity = await activity();
    assert.ok(guestActivity.meetups.some(row=>row.id===meeting));
    assert.ok(guestActivity.attended.some(row=>row.id===eventId));
    assert.ok(guestActivity.completed.some(row=>row.id===photoChallenge));
    assert.equal(guestActivity.ongoing.some(row=>row.id===photoChallenge),false);
    const futureEvent = (await db.query("select id from public.meetup_event_schedule($1) where title='Staff event'",[meeting])).rows[0].id;
    assert.equal((await db.query('select public.set_meetup_rsvp($1,true) result',[futureEvent])).rows[0].result,'joined');
    assert.ok((await activity()).upcoming.some(row=>row.id===futureEvent));
    await setActor(newcomer);
    const secondActivity = await activity();
    assert.equal(secondActivity.attended.some(row=>row.id===eventId),false);
    assert.equal(secondActivity.completed.some(row=>row.id===photoChallenge),false);
    assert.equal(secondActivity.upcoming.some(row=>row.id===futureEvent),false);
    await setActor(null);
    await assert.rejects(activity(),{code:'42501'});
    await setActor(host);
    const alertPost = (await db.query(
      "insert into public.community_posts(subject,body) values('Alert test','A visible post') returning id",
    )).rows[0].id;
    const muteReplies = enabled => db.query("select public.set_member_alert_mute('post_reply',$1)",[enabled]);
    await muteReplies(true);
    await setActor(guest);
    const react = liked => db.query('select public.set_community_like($1,$2)',[alertPost,liked]);
    await react(true);
    await react(false);
    await react(true);
    const addAlertReply = () => db.query(
      "insert into public.community_replies(post_id,body) values($1,'Reply notification test')",[alertPost],
    );
    await addAlertReply();
    assert.equal((await db.query('select id from public.member_alerts where target_id=$1',[alertPost])).rows.length,0);
    await setActor(host);
    assert.deepEqual((await db.query('select kind from public.member_alerts where target_id=$1',[alertPost])).rows,[{kind:'post_like'}]);
    await muteReplies(false);
    await setActor(guest);
    await addAlertReply();
    await setActor(host);
    assert.equal((await db.query("select id from public.member_alerts where target_id=$1 and kind='post_reply'",[alertPost])).rows.length,1);
    await setActor(newcomer);
    assert.equal((await db.query("select id from public.member_alerts where target_id=$1 and kind='meetup_approved'",[meeting])).rows.length,1);
    await setActor(guest);
    assert.equal((await db.query("select id from public.member_alerts where target_id=$1 and kind='meetup_approved'",[meeting])).rows.length,1);
    await setActor(host);
    assert.equal((await db.query("select id from public.member_alerts where target_id=$1 and kind='meetup_approved'",[meeting])).rows.length,0);
    assert.ok((await db.query("select id from public.member_alerts where kind='member_follow'")).rows.length>0);
    await setActor(guest);
    const remind = () => db.query('select public.refresh_my_meetup_reminders()');
    const reminderCount = async () => (await db.query(
      "select id from public.member_alerts where kind='meetup_reminder'",
    )).rows.length;
    await remind();
    assert.equal(await reminderCount(),0);
    await db.exec('reset role');
    await db.query("update public.meetup_events set starts_at=now()+interval '5 hours' where id=$1",[futureEvent]);
    await setActor(guest);
    await db.query("select public.set_member_alert_mute('meetup_reminder',true)");
    await remind();
    assert.equal(await reminderCount(),0);
    await db.query("select public.set_member_alert_mute('meetup_reminder',false)");
    await remind();
    await remind();
    assert.equal(await reminderCount(),1);
    await setActor(newcomer);
    await remind();
    assert.equal(await reminderCount(),0);
    await setActor(guest);
    await db.query('select public.set_meetup_rsvp($1,false)',[futureEvent]);
    assert.equal(await reminderCount(),0);
    const profilePhoto = guest+'/66666666-6666-4666-8666-666666666666';
    await db.query("update public.member_profiles set bio='Report snapshot',visibility='public',photo_path=$1 where nickname='GuestFollower'",[profilePhoto]);
    const reportMember = id => db.query("select public.submit_content_report('member',$1,'harassment') ok",[id]);
    await assert.rejects(reportMember(guest),{code:'22023'});
    await setActor(host);
    assert.equal((await reportMember(guest)).rows[0].ok,true);
    assert.equal((await reportMember(guest)).rows[0].ok,false);
    const memberReport = (await db.query(
      'select id,original from public.operator_content_reports() where target_id=$1',[guest],
    )).rows[0];
    assert.equal(memberReport.original.body,'Report snapshot');
    assert.equal(memberReport.original.photo_path,profilePhoto);
    await setActor(guest);
    await db.query("update public.member_profiles set bio='Edited profile',photo_path=null where nickname='GuestFollower'");
    await assert.rejects(db.query("select public.decide_content_report($1,'hidden')",[memberReport.id]),{code:'42501'});
    await setActor(host);
    assert.equal((await db.query("select public.decide_content_report($1,'hidden') ok",[memberReport.id])).rows[0].ok,true);
    assert.equal((await db.query("select nickname from public.member_profiles where nickname='GuestFollower'")).rows.length,0);
    await setActor(guest);
    await assert.rejects(db.query("update public.member_profiles set visibility='public' where nickname='GuestFollower'"),{code:'42501'});
    assert.equal((await db.query("select bio from public.member_profiles where nickname='GuestFollower'")).rows[0].bio,'Edited profile');
    await setActor(newcomer);
    await db.query("update public.member_profiles set visibility='public' where nickname='SecondGuest'");
    const blockedPost = (await db.query(
      "insert into public.community_posts(body) values('Blocked author post') returning id",
    )).rows[0].id;
    const blockQuery = (id,enabled) => db.query('select public.set_member_block($1,$2)',[id,enabled]);
    await setActor(guest);
    await db.query('select public.set_member_follow($1,true)',[newcomer]);
    await blockQuery(newcomer,true);
    await blockQuery(newcomer,true);
    assert.deepEqual((await db.query('select blocked_id from public.member_blocks')).rows,[{blocked_id:newcomer}]);
    assert.equal((await db.query('select id from public.community_posts where id=$1',[blockedPost])).rows.length,0);
    assert.equal((await db.query('select nickname from public.member_profiles where member_id=$1',[newcomer])).rows.length,0);
    assert.equal((await db.query('select followed_id from public.member_follows where followed_id=$1',[newcomer])).rows.length,0);
    await assert.rejects(db.query('select public.set_member_follow($1,true)',[newcomer]),{code:'42501'});
    await assert.rejects(db.query('select public.set_community_like($1,true)',[blockedPost]),{code:'42501'});
    await setActor(newcomer);
    assert.equal((await db.query('select blocked_id from public.member_blocks')).rows.length,0);
    assert.equal((await db.query('select id from public.community_posts where id=$1',[foodPost])).rows.length,0);
    await setActor(guest);
    await blockQuery(newcomer,false);
    assert.equal((await db.query('select id from public.community_posts where id=$1',[blockedPost])).rows.length,1);
    assert.equal((await db.query('select followed_id from public.member_follows where followed_id=$1',[newcomer])).rows.length,0);
    await assert.rejects(db.query("select * from public.operator_find_members('GuestFollower')"),{code:'42501'});
    await setActor(host);
    const directory = (await db.query("select * from public.operator_find_members('GuestFollower')")).rows;
    assert.equal(directory.length,1);
    assert.equal(directory[0].member_id,guest);
    assert.equal(directory[0].profile_state,'hidden');
    assert.equal(directory[0].deletion_requested,true);
    assert.equal(Object.hasOwn(directory[0],'email'),false);
    assert.equal((await db.query('select public.operator_member_summary() totals')).rows[0].totals.profiles_hidden,1);
    await setActor(null);
    await assert.rejects(db.query('select public.operator_member_summary()'),{code:'42501'});
    const spammer = '55555555-5555-4555-8555-555555555555';
    await db.exec('reset role');
    await db.query('insert into auth.users(id) values($1)',[spammer]);
    const publish = (suffix='') => db.query(
      "insert into public.community_posts(body) values('Rate limit test post '||$1) returning id",
      [suffix],
    );
    await setActor(spammer);
    for (let index=0;index<10;index++) {
      const created = (await publish(String(index))).rows[0].id;
      await db.query('delete from public.community_posts where id=$1',[created]);
    }
    await assert.rejects(publish('over'),{code:'PT429',detail:'post_short_limit'});
    await setActor(newcomer);
    assert.equal((await publish('other')).rows.length,1);
    await db.exec('reset role');
    await db.query(
      "update stayinko_private.submission_guard_events set accepted_at=now()-interval '11 minutes' where member_id=$1 and action='post'",
      [spammer],
    );
    await setActor(spammer);
    assert.equal((await publish('after-window')).rows.length,1);
    await assert.rejects(db.query('select * from public.operator_activity_log()'),{code:'42501'});
    await setActor(host);
    const auditLog = (await db.query('select * from public.operator_activity_log()')).rows;
    assert.ok(auditLog.some(row=>row.operator_id===host && row.action==='report_decision' && row.outcome==='hidden'));
    assert.ok(auditLog.some(row=>row.operator_id===host && row.action==='listing_approval'));
    assert.ok(auditLog.some(row=>row.operator_id===host && row.action==='account_deletion' && row.reference_id!==outsider));
    assert.ok(auditLog.some(row=>row.action==='help_status' && row.reference_id===helpId));
    assert.ok((await db.query("select action from public.operator_activity_log('help_status')")).rows.every(row=>row.action==='help_status'));
    await setActor(spammer);
    await db.query("insert into public.member_profiles(nickname,visibility) values('DirectTester','members')");
    const directThread = async target => (await db.query('select public.start_member_direct_thread($1) id',[target])).rows[0].id;
    const threadId = await directThread(newcomer);
    assert.equal(await directThread(newcomer),threadId);
    const requestId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const sendDirect = (key,body) => db.query(
      'select public.send_member_direct_message($1,$2,$3) id',[threadId,key,body],
    );
    const sent = (await sendDirect(requestId,'Hello member')).rows[0].id;
    assert.equal((await sendDirect(requestId,'Hello member')).rows[0].id,sent);
    await assert.rejects(sendDirect(requestId,'Different body'),{code:'22023'});
    await setActor(host);
    assert.equal((await db.query('select id from public.my_member_direct_threads($1)',[threadId])).rows.length,0);
    assert.equal((await db.query('select id from public.member_direct_messages where thread_id=$1',[threadId])).rows.length,0);
    await assert.rejects(sendDirect(requestId,'Unauthorized'),{code:'42501'});
    await setActor(newcomer);
    assert.equal(await directThread(spammer),threadId);
    assert.deepEqual((await db.query('select body from public.member_direct_messages where thread_id=$1',[threadId])).rows,[{body:'Hello member'}]);
    await blockQuery(spammer,true);
    assert.equal((await db.query('select can_send from public.my_member_direct_threads($1)',[threadId])).rows[0].can_send,false);
    await setActor(spammer);
    await assert.rejects(sendDirect('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Blocked message'),{code:'42501'});
    assert.equal((await db.query('select id from public.member_direct_messages where thread_id=$1',[threadId])).rows.length,1);
    const chatKey = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const sendChat = (text,key=chatKey) => db.query('select public.send_meetup_chat($1,$2,$3) id',[meeting,key,text]);
    await assert.rejects(sendChat('Not in this meetup'),{code:'42501'});
    await setActor(newcomer);
    const chatId = (await sendChat('Hello meetup')).rows[0].id;
    assert.equal((await sendChat('Hello meetup')).rows[0].id,chatId);
    await assert.rejects(sendChat('Changed retry'),{code:'22023'});
    await setActor(guest);
    const chatHistory = () => db.query('select id,body from public.meetup_chat_messages where meetup_id=$1',[meeting]);
    assert.deepEqual((await chatHistory()).rows,[{id:chatId,body:'Hello meetup'}]);
    await blockQuery(newcomer,true);
    assert.equal((await chatHistory()).rows.length,0);
    await blockQuery(newcomer,false);
    await membership(meeting,false);
    assert.equal((await chatHistory()).rows.length,0);
    await assert.rejects(sendChat('Former member'),{code:'42501'});
    await setActor(host);
    assert.deepEqual((await chatHistory()).rows,[{id:chatId,body:'Hello meetup'}]);
    const invite = async () => (await db.query('select * from public.my_friend_invite()')).rows[0];
    const accept = async code => (await db.query('select public.accept_friend_invite($1) result',[code])).rows[0].result;
    await assert.rejects(invite(),{code:'42501'});
    await db.exec('reset role');
    await db.query('update auth.users set email_confirmed_at=now() where id=any($1::uuid[])',[[host,guest,newcomer,spammer]]);
    await setActor(host);
    const hostCode = (await invite()).code;
    assert.equal((await invite()).code,hostCode);
    assert.equal(await accept(hostCode),'unavailable');
    await setActor(newcomer);
    const otherCode = (await invite()).code;
    await setActor(guest);
    assert.equal(await accept(hostCode),'accepted');
    assert.equal(await accept(hostCode),'accepted');
    assert.equal(await accept(otherCode),'already_linked');
    await setActor(host);
    assert.equal(Number((await invite()).accepted_count),1);
    await db.exec('reset role');
    await db.query("update auth.users set created_at=now()-interval '8 days' where id=$1",[spammer]);
    await setActor(spammer);
    assert.equal(await accept(hostCode),'window_closed');
    assert.equal(await accept(otherCode),'unavailable');
    await setActor(null);
    await assert.rejects(invite(),{code:'42501'});
    const achievements = async () => (await db.query('select public.my_member_achievements() result')).rows[0].result;
    await assert.rejects(achievements(),{code:'42501'});
    await setActor(guest);
    assert.deepEqual(await achievements(),{first_post:true,first_attendance:true,first_challenge:true,first_referral:false});
    await setActor(host);
    assert.deepEqual(await achievements(),{first_post:true,first_attendance:false,first_challenge:false,first_referral:true});
    await setActor(newcomer);
    assert.equal((await achievements()).first_attendance,false);
    await setActor(spammer);
    const postsByMember = (await db.query('select id from public.community_posts where author_id=$1',[spammer])).rows;
    for (const post of postsByMember) await db.query('delete from public.community_posts where id=$1',[post.id]);
    await db.query("insert into public.community_posts(body,quote_id) values('',$1)",[alertPost]);
    assert.equal((await achievements()).first_post,false);
    const suggestions = async () => (await db.query('select public.my_discovery_suggestions() result')).rows[0].result;
    await setActor(host);
    await db.query("update public.member_profiles set visibility='public', interests=array['Travel'],city='Seoul' where nickname='Seoul_Guest'");
    const suggestedMeetup = (await db.query(
      "insert into public.meetups(title,description,city,topic) values('Weekend trip','Explore the city together','Seoul','Travel') returning id"
    )).rows[0].id;
    await setActor(newcomer);
    await db.query("update public.member_profiles set interests=array['Travel'],city='Seoul' where nickname='SecondGuest'");
    await setActor(spammer);
    await db.query("update public.member_profiles set interests=array['Travel'],city='Seoul' where nickname='DirectTester'");
    const discovery = await suggestions();
    assert.deepEqual(discovery.members,[{nickname:'Seoul_Guest',topics:['Travel'],same_city:true}]);
    assert.deepEqual(discovery.meetups.find(meetup => meetup.id===suggestedMeetup),{
      id:suggestedMeetup,title:'Weekend trip',city:'Seoul',match_topic:'Travel',same_city:true,
    });
    await membership(suggestedMeetup,true);
    assert.equal((await suggestions()).meetups.some(meetup => meetup.id===suggestedMeetup),false);
    await setActor(null);
    await assert.rejects(suggestions(),{code:'42501'});
    const activitySummary = async () => (await db.query('select public.my_activity_summary() result')).rows[0].result;
    await assert.rejects(activitySummary(),{code:'42501'});
    await setActor(spammer);
    assert.deepEqual(await activitySummary(),{
      posts:{days_7:0,days_30:0},attended:{days_7:0,days_30:0},
      checkins:{days_7:0,days_30:0},referrals:{days_7:0,days_30:0},
    });
    await setActor(host);
    assert.deepEqual((await activitySummary()).referrals,{days_7:1,days_30:1});
    await db.exec('reset role');
    await db.query("update stayinko_private.friend_referrals set accepted_at=now()-interval '8 days' where inviter_id=$1",[host]);
    await setActor(host);
    assert.deepEqual((await activitySummary()).referrals,{days_7:0,days_30:1});
    await setActor(guest);
    assert.deepEqual((await activitySummary()).attended,{days_7:1,days_30:1});
    assert.deepEqual((await activitySummary()).referrals,{days_7:0,days_30:0});
    const propose = () => db.query("insert into public.brand_partnership_requests(brand,proposal) values('Travel Club','A local travel guide collaboration') returning id");
    await setActor(null);
    await assert.rejects(propose(),{code:'42501'});
    await setActor(guest);
    const proposal = (await propose()).rows[0].id;
    await assert.rejects(propose(),{code:'23505'});
    await assert.rejects(db.query("select * from public.operator_brand_partnerships('pending')"),{code:'42501'});
    await setActor(newcomer);
    assert.equal((await db.query('select id from public.brand_partnership_requests where id=$1',[proposal])).rows.length,0);
    await assert.rejects(db.query("select public.operator_review_brand_partnership($1,'accepted')",[proposal]),{code:'42501'});
    await setActor(host);
    assert.equal((await db.query("select id from public.operator_brand_partnerships('pending')")).rows[0].id,proposal);
    const reviewPartnership = async status => (await db.query('select public.operator_review_brand_partnership($1,$2) decided',[proposal,status])).rows[0].decided;
    assert.equal(await reviewPartnership('accepted'),true);
    assert.equal(await reviewPartnership('declined'),false);
    await setActor(guest);
    assert.equal((await db.query('select status from public.brand_partnership_requests where id=$1',[proposal])).rows[0].status,'accepted');
    const sponsor = async () => (await db.query('select * from public.latest_sponsored_post()')).rows;
    const saveSponsor = async (id,withdraw=false) => (await db.query(
      "select public.operator_save_sponsored_post($1,'Weekend guide','Explore the city with Travel Club.',$2) saved",
      [id,withdraw],
    )).rows[0].saved;
    const pendingProposal = (await propose()).rows[0].id;
    await assert.rejects(saveSponsor(proposal),{code:'42501'});
    await setActor(host);
    assert.equal(await saveSponsor(pendingProposal),false);
    assert.equal(await saveSponsor(proposal),true);
    await setActor(null);
    assert.deepEqual(await sponsor(),[{brand:'Travel Club',headline:'Weekend guide',body:'Explore the city with Travel Club.'}]);
    await assert.rejects(db.query('select * from stayinko_private.sponsored_posts'),{code:'42501'});
    await setActor(host);
    assert.equal(await saveSponsor(proposal,true),true);
    assert.equal(await saveSponsor(proposal,true),false);
    await setActor(null);
    assert.deepEqual(await sponsor(),[]);
    const linkSponsor = async (requestId,challengeId) => (await db.query(
      'select public.operator_link_sponsored_challenge($1,$2) linked',[requestId,challengeId],
    )).rows[0].linked;
    const challengeSponsors = async () => (await db.query('select * from public.challenge_sponsors($1)',[[challenge]])).rows;
    await assert.rejects(linkSponsor(proposal,challenge),{code:'42501'});
    await setActor(guest);
    await assert.rejects(db.query('select * from public.operator_sponsor_challenge_options($1)',[proposal]),{code:'42501'});
    await setActor(host);
    assert.equal(await linkSponsor(pendingProposal,challenge),false);
    assert.equal(await linkSponsor(proposal,challenge),true);
    const choices = await db.query('select * from public.operator_sponsor_challenge_options($1)',[proposal]);
    assert.equal(choices.rows[0].challenge_id,challenge);
    assert.equal(choices.rows[0].is_linked,true);
    await setActor(null);
    assert.deepEqual(await challengeSponsors(),[{challenge_id:challenge,brand:'Travel Club'}]);
    await setActor(host);
    assert.equal(await linkSponsor(proposal,null),true);
    await setActor(null);
    assert.deepEqual(await challengeSponsors(),[]);
    const premium = async () => (await db.query('select is_active from public.my_premium_access()')).rows;
    const grantPremium = async () => (await db.query(
      "select public.operator_set_member_premium($1,(now() at time zone 'Asia/Seoul')::date) changed",[guest],
    )).rows[0].changed;
    await assert.rejects(premium(),{code:'42501'});
    await setActor(guest);
    await assert.rejects(grantPremium(),{code:'42501'});
    await setActor(host);
    assert.equal(await grantPremium(),true);
    assert.equal(await grantPremium(),false);
    assert.equal(await saveSponsor(proposal),true);
    await setActor(guest);
    assert.deepEqual(await premium(),[{is_active:true}]);
    assert.deepEqual(await sponsor(),[]);
    await setActor(newcomer);
    assert.deepEqual(await premium(),[]);
    assert.equal((await sponsor()).length,1);
    await db.exec('reset role');
    await db.query("update stayinko_private.premium_access set valid_through=(now() at time zone 'Asia/Seoul')::date-1 where member_id=$1",[guest]);
    await setActor(guest);
    assert.deepEqual(await premium(),[{is_active:false}]);
    assert.equal((await sponsor()).length,1);
    await setActor(host);
    assert.equal((await db.query('select public.operator_set_member_premium($1,null) changed',[guest])).rows[0].changed,true);
    const premiumLog = await db.query("select outcome from public.operator_activity_log('premium_access') where reference_id=$1",[guest]);
    assert.deepEqual(premiumLog.rows.map(row=>row.outcome).sort(),['granted','revoked']);
    const feeEvent = (fee,currency) => db.query(
      "insert into public.meetup_events(meetup_id,title,venue,starts_at,capacity,fee_minor,fee_currency) values($1,'Paid date','Station cafe',now()+interval '5 days',12,$2,$3)",
      [openMeeting,fee,currency],
    );
    await assert.rejects(feeEvent(-1,'USD'),{code:'23514'});
    await assert.rejects(feeEvent(500,'XXX'),{code:'23514'});
    await feeEvent(1999,'USD');
    await setActor(guest);
    await membership(openMeeting,true);
    await assert.rejects(feeEvent(50,'USD'),{code:'42501'});
    const eventPrices = (await db.query("select title,fee_minor,fee_currency from public.meetup_event_schedule($1) where title in ('Paid date','Coffee meetup')",[openMeeting])).rows;
    assert.deepEqual(eventPrices,[
      {title:'Paid date',fee_minor:1999,fee_currency:'USD'},
      {title:'Coffee meetup',fee_minor:0,fee_currency:'KRW'},
    ]);
    await setActor(null);
    await assert.rejects(db.query('select * from public.meetup_event_schedule($1)',[openMeeting]),{code:'42501'});
    await db.exec('reset role');
    await db.query(`
      insert into public.meetup_events(meetup_id,title,venue,starts_at,capacity)
      select $1,'Past date '||i,'Station cafe',now()-i*interval '1 day',12
      from generate_series(1,55) i
    `,[openMeeting]);
    await setActor(guest);
    const crowdedSchedule = (await db.query('select id,title from public.meetup_event_schedule($1)',[openMeeting])).rows;
    assert.equal(crowdedSchedule.length,50);
    assert.deepEqual(crowdedSchedule.slice(0,3).map(event=>event.title),['Paid date','Coffee meetup','Past date 1']);
    const crowdedCompletion = (await db.query('select event_id from public.meetup_event_completion($1)',[openMeeting])).rows;
    assert.deepEqual(crowdedCompletion.map(event=>event.event_id),crowdedSchedule.map(event=>event.id));
    await setActor(null);
    const reviewStatuses = async id => (await db.query('select status,review_note from public.my_housing_review_statuses($1)',[[id]])).rows;
    await assert.rejects(reviewStatuses(listing),{code:'42501'});
    await setActor(guest);
    const correctionListing = (await db.query(
      "insert into public.housing_listings(name,city,type,price,deposit,short_stay,description) values('Needs corrections','Seoul','studio',400000,0,true,'Missing floor information') returning id",
    )).rows[0].id;
    assert.deepEqual(await reviewStatuses(correctionListing),[{status:'evidence_needed',review_note:null}]);
    const firstDocument = guest+'/corrections-a';
    const secondDocument = guest+'/corrections-b';
    await db.exec('reset role');
    await db.query("insert into storage.objects(bucket_id,name) values('housing-documents',$1),('housing-documents',$2)",[firstDocument,secondDocument]);
    await setActor(guest);
    await db.query("select public.submit_housing_review($1,$2,'QA-CORRECTION')",[correctionListing,firstDocument]);
    assert.deepEqual(await reviewStatuses(correctionListing),[{status:'pending',review_note:null}]);
    const requestChanges = async revision => (await db.query(
      "select public.request_housing_review_changes($1,$2,$3,'Please add the floor and accessibility details.') changed",
      [correctionListing,firstDocument,revision],
    )).rows[0].changed;
    await assert.rejects(requestChanges('invalid'),{code:'42501'});
    await setActor(host);
    assert.deepEqual(await reviewStatuses(correctionListing),[]);
    const currentRevision = async () => (await db.query('select revision from public.operator_housing_reviews() where id=$1',[correctionListing])).rows[0]?.revision;
    const originalRevision = await currentRevision();
    assert.equal(await requestChanges('stale'),false);
    assert.equal(await requestChanges(originalRevision),true);
    assert.equal(await requestChanges(originalRevision),false);
    assert.equal(await currentRevision(),undefined);
    assert.equal((await db.query('select public.approve_housing_listing($1,$2,$3) approved',[correctionListing,firstDocument,originalRevision])).rows[0].approved,false);
    assert.equal((await db.query("select outcome from public.operator_activity_log('housing_review') where reference_id=$1",[correctionListing])).rows[0].outcome,'changes_requested');
    await setActor(guest);
    assert.deepEqual(await reviewStatuses(correctionListing),[
      {status:'changes_requested',review_note:'Please add the floor and accessibility details.'},
    ]);
    await db.query("update public.housing_listings set description='Third floor with elevator' where id=$1",[correctionListing]);
    assert.equal((await reviewStatuses(correctionListing))[0].status,'changes_requested');
    await db.query("select public.submit_housing_review($1,$2,'QA-CORRECTION')",[correctionListing,secondDocument]);
    assert.deepEqual(await reviewStatuses(correctionListing),[{status:'pending',review_note:null}]);
    await setActor(host);
    const newRevision = await currentRevision();
    assert.ok(newRevision);
    assert.equal((await db.query('select public.approve_housing_listing($1,$2,$3) approved',[correctionListing,secondDocument,originalRevision])).rows[0].approved,false);
    assert.equal((await db.query('select public.approve_housing_listing($1,$2,$3) approved',[correctionListing,secondDocument,newRevision])).rows[0].approved,true);
    await setActor(guest);
    assert.deepEqual(await reviewStatuses(correctionListing),[{status:'approved',review_note:null}]);
    const dashboard = async () => (await db.query('select public.operator_dashboard() summary')).rows[0].summary;
    await assert.rejects(dashboard(),{code:'42501'});
    const reportDetail = () => db.query('select original,decision from public.operator_report_by_id($1)',[reportId]);
    await assert.rejects(reportDetail(),{code:'42501'});
    await setActor(null);
    await assert.rejects(dashboard(),{code:'42501'});
    await setActor(host);
    const overview = await dashboard();
    for (const key of ['members','monthly_posts','hidden_posts','reports','reviews','help','deletions']) assert.ok(Number.isInteger(overview[key]));
    assert.ok(overview.recent.length>0 && overview.recent.length<=5);
    assert.ok(overview.recent.every(row=>!('operator_id' in row)));
    assert.ok(overview.recent_reports.every(row=>!('original' in row)));
    assert.ok(overview.pending_reports.every(row=>row.decision==='pending'));
    assert.deepEqual((await reportDetail()).rows[0],{original:audit.original,decision:'hidden'});
    const recordError = (operation,status) => db.query('select public.record_service_error($1,$2::smallint)',[operation,status]);
    const readErrors = () => db.query('select * from public.operator_service_errors()');
    await setActor(null);
    await recordError('login',503);
    await assert.rejects(recordError('post_create',503),{code:'42501'});
    await assert.rejects(readErrors(),{code:'42501'});
    await setActor(guest);
    await assert.rejects(recordError('post_create',400),{code:'22023'});
    await recordError('post_create',502);
    await recordError('housing_create',0);
    await assert.rejects(readErrors(),{code:'42501'});
    await setActor(host);
    const errors = (await readErrors()).rows;
    assert.deepEqual(errors.map(row=>row.operation).sort(),['housing_create','login','post_create']);
    assert.deepEqual(Object.keys(errors[0]).sort(),['bucket_at','occurrences','operation','status']);
    const intakeCases = [
      ['help_requests',"select public.submit_help_request('airport','Seoul',(now() at time zone 'Asia/Seoul')::date,$1,true) id"],
      ['housing_inquiries',"select public.submit_housing_inquiry('Hongdae',(now() at time zone 'Asia/Seoul')::date,2,500000,$1,true) id"],
    ];
    for (const [table,sql] of intakeCases) {
      const email = table+'@example.test';
      await setActor(null);
      assert.ok((await db.query(sql,[email])).rows[0].id);
      assert.ok((await db.query(sql,[' '+email.toUpperCase()+' '])).rows[0].id);
      await assert.rejects(db.query(sql,[email]),{code:'PT429',detail:'short_limit'});
      await db.exec('reset role');
      await db.query(`update stayinko_private.${table} set created_at=now()-interval '16 minutes' where contact=$1`,[email]);
      await setActor(null);
      assert.ok((await db.query(sql,[email])).rows[0].id);
      await assert.rejects(db.query(sql,[email]),{code:'PT429',detail:'daily_limit'});
      await db.exec('reset role');
      await db.query(`update stayinko_private.${table} set created_at=now()-interval '25 hours' where contact=$1`,[email]);
      await setActor(null);
      assert.ok((await db.query(sql,[email])).rows[0].id);
    }
    const suspensionDate = "(now() at time zone 'Asia/Seoul')::date";
    const suspendMember = id => db.query(
      `select public.operator_set_member_suspension($1,${suspensionDate},'Repeated abusive messages') ok`,[id],
    );
    const liftMember = id => db.query('select public.operator_set_member_suspension($1,null,null) ok',[id]);
    await setActor(newcomer);
    await assert.rejects(suspendMember(spammer),{code:'42501'});
    await assert.rejects(db.query('select * from public.operator_member_suspension($1)',[newcomer]),{code:'42501'});
    await blockQuery(spammer,false);
    await membership(meeting,true);
    await setActor(host);
    await assert.rejects(suspendMember(host),{code:'22023'});
    assert.equal((await suspendMember(newcomer)).rows[0].ok,true);
    assert.equal((await suspendMember(newcomer)).rows[0].ok,false);
    await setActor(newcomer);
    const draftWhileSuspended = () => db.query("insert into public.community_posts(body) values('After the restriction') returning id");
    await assert.rejects(draftWhileSuspended(),{code:'PT423'});
    await assert.rejects(sendDirect('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','Restricted message'),{code:'PT423'});
    await assert.rejects(sendChat('Restricted chat','ffffffff-ffff-4fff-8fff-ffffffffffff'),{code:'PT423'});
    await setActor(host);
    assert.equal((await liftMember(newcomer)).rows[0].ok,true);
    assert.equal((await liftMember(newcomer)).rows[0].ok,false);
    assert.equal((await suspendMember(newcomer)).rows[0].ok,true);
    const suspensionLog = await db.query("select outcome from public.operator_activity_log('member_suspension') where reference_id=$1",[newcomer]);
    assert.deepEqual(suspensionLog.rows.map(row=>row.outcome).sort(),['restored','suspended','suspended']);
    await db.exec('reset role');
    await db.query("update stayinko_private.member_suspensions set ends_at=now()-interval '1 minute' where member_id=$1",[newcomer]);
    await setActor(newcomer);
    assert.equal((await draftWhileSuspended()).rows.length,1);
  } finally {
    await db.close();
  }
});

// 운영 DB는 저장소 마이그레이션을 전부 적용한 상태가 아니다.
// community_member_visible, listing_review_documents, operator_activity_log,
// housing-documents 버킷이 없는 최소 환경에서도 027000이 적용돼야 한다.
test('room post evidence review applies without the earlier optional objects',async ()=>{
  const db = new PGlite();
  const operator = '11111111-1111-4111-8111-111111111111';
  const author = '22222222-2222-4222-8222-222222222222';
  const outsider = '33333333-3333-4333-8333-333333333333';
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema storage;
      create schema stayinko_private;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      grant usage on schema auth to authenticated,anon;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
      create function storage.foldername(path text) returns text[] language sql immutable
      as $stub$ select (string_to_array(path,'/'))[1:cardinality(string_to_array(path,'/'))-1] $stub$;
      create table stayinko_private.help_operators(user_id uuid primary key);
      create table public.community_posts(
        id uuid primary key default gen_random_uuid(),
        author_id uuid not null default auth.uid(),
        subject text,body text,post_details jsonb not null default '{}',
        moderation_hidden boolean not null default false);
      alter table public.community_posts enable row level security;
      create policy "Members can read community posts" on public.community_posts
        for select to anon,authenticated using (not moderation_hidden);
      create policy "Members insert own posts" on public.community_posts
        for insert to authenticated with check (author_id=auth.uid());
      grant select,insert,update on public.community_posts to anon,authenticated;
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated;
      grant select,insert on storage.objects to authenticated;
    `);
    await db.query('insert into auth.users(id) values($1),($2),($3)',[operator,author,outsider]);
    await db.query('insert into stayinko_private.help_operators(user_id) values($1)',[operator]);
    const migration = await readFile(
      new URL('20261213027000_room_post_evidence_review.sql',migrations),'utf8');
    await db.exec(migration);
    // 두 번 적용해도 깨지지 않아야 한다(멱등).
    await db.exec(migration);
    const bucket = await db.query(
      "select public from storage.buckets where id='housing-documents'");
    assert.deepEqual(bucket.rows,[{public:false}]);

    async function setActor(id) {
      await db.exec(id ? 'set role authenticated' : 'set role anon');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id || '']);
    }
    await setActor(author);
    const room = (await db.query(
      `insert into public.community_posts(subject,body,post_details)
       values('Room','Body','{"kind":"room","neighborhood":"Sinchon","rent":500000,"deposit":0,"available":"2027-01-20"}')
       returning id,review_status`)).rows[0];
    assert.equal(room.review_status,'pending');
    await setActor(outsider);
    assert.equal((await db.query('select id from public.community_posts where id=$1',[room.id])).rows.length,0);
    await setActor(null);
    assert.equal((await db.query('select id from public.community_posts where id=$1',[room.id])).rows.length,0);
    await setActor(operator);
    assert.equal((await db.query('select id from public.community_posts where id=$1',[room.id])).rows.length,1);

    const evidence = author+'/lease.pdf';
    await setActor(author);
    await db.query("insert into storage.objects(bucket_id,name) values('housing-documents',$1)",[evidence]);
    await db.query('select public.submit_room_post_review($1,$2,$3,true)',[room.id,evidence,'lease']);
    await setActor(outsider);
    assert.equal((await db.query('select name from storage.objects where name=$1',[evidence])).rows.length,0);
    await setActor(operator);
    assert.equal((await db.query('select name from storage.objects where name=$1',[evidence])).rows.length,1);
    const revision = (await db.query(
      'select revision from public.operator_room_post_reviews() where id=$1',[room.id])).rows[0].revision;
    assert.equal((await db.query(
      'select public.operator_decide_room_post_review($1,$2,$3,true) ok',
      [room.id,evidence,revision])).rows[0].ok,true);
    await setActor(outsider);
    assert.equal((await db.query('select id from public.community_posts where id=$1',[room.id])).rows.length,1);
  } finally {
    await db.close();
  }
});

// 운영 DB처럼 member_profiles 등이 없는 최소 환경에서도 028000이 적용되고,
// 인증 배지는 auth.users 기준으로만 판단되며 후기 규칙이 강제돼야 한다.
test('email badge and help reviews enforce trust boundaries',async ()=>{
  const db = new PGlite();
  const helper = '11111111-1111-4111-8111-111111111111';
  const requester = '22222222-2222-4222-8222-222222222222';
  const outsider = '33333333-3333-4333-8333-333333333333';
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      grant usage on schema auth to authenticated,anon;
      create table public.community_posts(
        id uuid primary key default gen_random_uuid(),
        author_id uuid not null default auth.uid(),
        subject text,body text,post_details jsonb not null default '{}',
        moderation_hidden boolean not null default false);
      alter table public.community_posts enable row level security;
      create policy "Members can read community posts" on public.community_posts
        for select to anon,authenticated using (not moderation_hidden);
      create policy "Members insert own posts" on public.community_posts
        for insert to authenticated with check (author_id=auth.uid());
      grant select,insert,update on public.community_posts to anon,authenticated;
    `);
    await db.query(
      'insert into auth.users(id,email_confirmed_at) values($1,now()),($2,null),($3,now())',
      [helper,requester,outsider]);
    const migration = await readFile(
      new URL('20261213028000_email_badge_help_reviews.sql',migrations),'utf8');
    await db.exec(migration);
    await db.exec(migration);

    async function setActor(id) {
      await db.exec(id ? 'set role authenticated' : 'set role anon');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id || '']);
    }
    // 배지는 서버 데이터 기준: 인증한 helper만 true, requester는 false.
    await setActor(null);
    const trust = await db.query(
      'select member_id,email_verified,review_count from public.member_trust($1) order by member_id',
      [[helper,requester,outsider]]);
    assert.deepEqual(trust.rows.map(row=>[row.member_id,row.email_verified,row.review_count]),[
      [helper,true,0],[requester,false,0],[outsider,true,0],
    ]);

    await setActor(helper);
    const offer = (await db.query(
      `insert into public.community_posts(subject,body,post_details)
       values('Help offered','Body','{"kind":"offer","service":"translate","region":"Seoul"}')
       returning id`)).rows[0].id;
    // 교류 없는 후기와 자기 후기는 거부된다.
    await setActor(outsider);
    await assert.rejects(
      db.query('select public.submit_help_review($1,$2,5,$3)',[offer,helper,'Great']),
      {code:'42501'});
    await setActor(helper);
    await assert.rejects(
      db.query('select public.submit_help_review($1,$2,5,$3)',[offer,helper,'Self']),
      {code:'22023'});
    // 댓글로 교류한 뒤에는 후기를 남길 수 있고, 중복은 거부된다.
    await setActor(requester);
    await db.query(
      "insert into public.community_replies(post_id,body) values($1,'Please help')",[offer]);
    const candidates = await db.query(
      'select member_id from public.help_review_candidates($1)',[offer]);
    assert.deepEqual(candidates.rows.map(row=>row.member_id),[helper]);
    await db.query('select public.submit_help_review($1,$2,5,$3)',[offer,helper,'Kind and clear']);
    await assert.rejects(
      db.query('select public.submit_help_review($1,$2,4,$3)',[offer,helper,'Again']),
      {code:'23505'});
    // 타인 명의 직접 삽입은 권한이 없어 거부된다.
    await assert.rejects(
      db.query(
        `insert into public.help_reviews(post_id,reviewer_id,reviewee_id,rating)
         values($1,$2,$3,5)`,[offer,outsider,helper]));

    // request 글은 작성자가 댓글 단 회원에게만 후기를 남긴다.
    const request = (await db.query(
      `insert into public.community_posts(subject,body,post_details)
       values('Help wanted','Body','{"kind":"request","service":"hospital","region":"Seoul"}')
       returning id`)).rows[0].id;
    await setActor(helper);
    await db.query(
      "insert into public.community_replies(post_id,body) values($1,'I can help')",[request]);
    await setActor(requester);
    await assert.rejects(
      db.query('select public.submit_help_review($1,$2,5,$3)',[request,outsider,'No reply']),
      {code:'42501'});
    await db.query('select public.submit_help_review($1,$2,4,$3)',[request,helper,'Helpful']);

    await setActor(null);
    const summary = await db.query(
      'select review_count,average_rating from public.member_trust($1)',[[helper]]);
    assert.equal(summary.rows[0].review_count,2);
    assert.equal(Number(summary.rows[0].average_rating),4.5);
    assert.equal((await db.query('select id from public.help_reviews')).rows.length,2);
  } finally {
    await db.close();
  }
});

// 기획 v2: 승인된 방 글은 14일이 지나면 재확인이 필요하고, 재확인하지
// 않으면 목록·검색에서 숨겨진다. 작성자 재확인으로 다시 공개된다.
test('room post reconfirmation hides stale posts until the author reconfirms',async ()=>{
  const db = new PGlite();
  const operator = '11111111-1111-4111-8111-111111111111';
  const author = '22222222-2222-4222-8222-222222222222';
  const outsider = '33333333-3333-4333-8333-333333333333';
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema storage;
      create schema stayinko_private;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      grant usage on schema auth to authenticated,anon;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
      create function storage.foldername(path text) returns text[] language sql immutable
      as $stub$ select (string_to_array(path,'/'))[1:cardinality(string_to_array(path,'/'))-1] $stub$;
      create table stayinko_private.help_operators(user_id uuid primary key);
      create table public.community_posts(
        id uuid primary key default gen_random_uuid(),
        author_id uuid not null default auth.uid(),
        subject text,body text,post_details jsonb not null default '{}',
        moderation_hidden boolean not null default false,
        created_at timestamptz not null default now());
      alter table public.community_posts enable row level security;
      create policy "Members can read community posts" on public.community_posts
        for select to anon,authenticated using (not moderation_hidden);
      create policy "Members insert own posts" on public.community_posts
        for insert to authenticated with check (author_id=auth.uid());
      create policy "Members update own posts" on public.community_posts
        for update to authenticated using (author_id=auth.uid())
        with check (author_id=auth.uid());
      grant select,insert,update on public.community_posts to anon,authenticated;
      create table public.member_alerts(
        id uuid primary key default gen_random_uuid(),
        recipient_id uuid not null,kind text not null
          check(kind in ('message','post_reply')),
        target_id uuid not null,title text not null,activity_key text,
        read_at timestamptz,created_at timestamptz not null default now(),
        unique(recipient_id,kind,activity_key));
      alter table public.member_alerts enable row level security;
      grant select,update(read_at) on public.member_alerts to authenticated;
      create policy "Members read their own alerts" on public.member_alerts
        for select to authenticated using (recipient_id=auth.uid());
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated;
      grant select,insert on storage.objects to authenticated;
    `);
    await db.query('insert into auth.users(id) values($1),($2),($3)',[operator,author,outsider]);
    await db.query('insert into stayinko_private.help_operators(user_id) values($1)',[operator]);
    for (const file of ['20261213027000_room_post_evidence_review.sql',
                        '20261213029000_room_post_reconfirmation.sql']) {
      const migration = await readFile(new URL(file,migrations),'utf8');
      await db.exec(migration);
      // 두 번 적용해도 깨지지 않아야 한다(멱등).
      await db.exec(migration);
    }
    async function setActor(id) {
      await db.exec(id ? 'set role authenticated' : 'set role anon');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id || '']);
    }
    const visible = async () =>
      (await db.query('select id from public.community_posts')).rows.length;

    await setActor(author);
    const room = (await db.query(
      `insert into public.community_posts(subject,body,post_details)
       values('Room','Body','{"kind":"room","neighborhood":"Sinchon","rent":500000,"deposit":0,"available":"2027-01-20"}')
       returning id`)).rows[0];
    const evidence = author+'/lease.pdf';
    await db.query("insert into storage.objects(bucket_id,name) values('housing-documents',$1)",[evidence]);
    await db.query('select public.submit_room_post_review($1,$2,$3,true)',[room.id,evidence,'lease']);
    await setActor(operator);
    const revision = (await db.query(
      'select revision from public.operator_room_post_reviews() where id=$1',[room.id])).rows[0].revision;
    assert.equal((await db.query(
      'select public.operator_decide_room_post_review($1,$2,$3,true) ok',
      [room.id,evidence,revision])).rows[0].ok,true);
    await setActor(outsider);
    assert.equal(await visible(),1);

    // 14일 경계 안쪽에서는 보이고, 지나면 숨겨진다.
    await db.exec('reset role');
    await db.query(
      "update public.community_posts set reviewed_at=now()-interval '14 days'+interval '1 minute',room_reconfirmed_at=null where id=$1",
      [room.id]);
    await setActor(outsider);
    assert.equal(await visible(),1);
    await db.exec('reset role');
    await db.query(
      "update public.community_posts set reviewed_at=now()-interval '14 days'-interval '1 minute' where id=$1",
      [room.id]);
    await setActor(outsider);
    assert.equal(await visible(),0);
    await setActor(null);
    assert.equal(await visible(),0);
    // 작성자와 운영자는 계속 볼 수 있다.
    await setActor(author);
    assert.equal(await visible(),1);
    const status = (await db.query(
      'select status,reconfirmation_needed from public.my_room_post_review_statuses($1)',
      [[room.id]])).rows[0];
    assert.deepEqual(status,{status:'approved',reconfirmation_needed:true});
    await setActor(operator);
    assert.equal(await visible(),1);

    // 재확인 알림은 한 번만 만들어진다.
    await setActor(author);
    assert.equal((await db.query(
      'select public.refresh_my_room_reconfirmation_alerts() n')).rows[0].n,1);
    assert.equal((await db.query(
      'select public.refresh_my_room_reconfirmation_alerts() n')).rows[0].n,0);
    assert.equal((await db.query(
      "select kind from public.member_alerts where read_at is null")).rows.length,1);

    // 타인은 재확인할 수 없고, 작성자 재확인으로 다시 공개된다.
    await setActor(outsider);
    await assert.rejects(db.query('select public.reconfirm_room_post($1)',[room.id]),{code:'42501'});
    await setActor(author);
    assert.ok((await db.query('select public.reconfirm_room_post($1) at', [room.id])).rows[0].at);
    assert.equal((await db.query(
      "select kind from public.member_alerts where read_at is null")).rows.length,0);
    await setActor(outsider);
    assert.equal(await visible(),1);

    // 가격 변경은 기존 규칙대로 증빙 재확인 대기가 된다.
    await setActor(author);
    await db.query(
      `update public.community_posts
          set post_details=post_details || '{"rent":550000}'::jsonb where id=$1`,
      [room.id]);
    const afterEdit = (await db.query(
      'select status,reconfirmation_needed from public.my_room_post_review_statuses($1)',
      [[room.id]])).rows[0];
    assert.deepEqual(afterEdit,{status:'pending',reconfirmation_needed:false});
    await setActor(outsider);
    assert.equal(await visible(),0);
  } finally {
    await db.close();
  }
});

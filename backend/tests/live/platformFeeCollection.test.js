'use strict';
const {after,before,test}=require('node:test');
const assert=require('node:assert/strict');
const h=require('./helpers');

const period='month=11&year=2026';
let ctx,tenant,ownerId,previousRate;

before(async()=>{
  ctx=await h.startServer();
  tenant=await h.createTenant(ctx,'incrementalfees');
  ownerId=(await h.db.queryOne('SELECT id FROM generator_owners WHERE user_id=?',[tenant.userId])).id;
  previousRate=(await h.db.queryOne("SELECT setting_value FROM platform_settings WHERE setting_key='platform_fee_per_subscriber'")).setting_value;
  await setRate('0.1000');
});

after(async()=>{
  if(previousRate!==undefined)await setRate(previousRate);
  await h.stopServer(ctx);
});

async function setRate(value){
  h.expectStatus(await ctx.call('PUT','/api/admin/settings/platform_fee_per_subscriber',{
    token:ctx.adminToken,body:{value},
  }),200);
}

async function addSubscriber(name,startDate='2026-11-01'){
  return h.expectStatus(await ctx.call('POST','/api/owner/subscribers/create',{
    token:tenant.token,body:{full_name:name,location_address:'QA address',plan_id:tenant.plan.id,start_date:startDate},
  }),201);
}

async function collection(){
  const result=h.expectStatus(await ctx.call('GET',`/api/admin/platform-fees?${period}`,{token:ctx.adminToken}),200);
  return result.rows.find(row=>row.owner_id===ownerId);
}

function quote(row){
  return {
    received_subscriber_count:row.received_subscriber_count,
    pending_subscriber_count:row.pending_subscriber_count,
    pending_amount_usd:row.pending_amount_usd,
  };
}

function confirm(id,body){
  return ctx.call('PUT',`/api/admin/platform-fees/${id}/confirm`,{token:ctx.adminToken,body});
}

test('same-month arrivals reopen only their outstanding fee and concurrent confirmations cannot collect it twice',async()=>{
  const first=await addSubscriber('First Fee Subscriber');
  const initial=await collection();
  assert.deepEqual(quote(initial),{
    received_subscriber_count:0,pending_subscriber_count:1,pending_amount_usd:'0.1000',
  });
  const {collection:receipt}=h.expectStatus(await confirm(initial.id,quote(initial)),200);
  assert.equal(receipt.status,'received');
  assert.equal(receipt.received_amount_usd,'0.1000');

  await setRate('0.2500');
  const second=await addSubscriber('New Fee Subscriber','2026-11-15');
  await addSubscriber('Next Month Fee Subscriber','2026-12-01');
  const later=await collection();
  assert.equal(later.id,initial.id);
  assert.equal(later.status,'pending');
  assert.equal(later.subscriber_count,2);
  assert.equal(later.expected_amount_usd,'0.2000');
  assert.equal(later.received_amount_usd,'0.1000');
  assert.equal(later.pending_subscriber_count,1);
  assert.equal(later.pending_amount_usd,'0.1000');
  const pendingReport=h.expectStatus(await ctx.call('GET',`/api/admin/reports/summary?${period}`,{token:ctx.adminToken}),200);
  const reopened=pendingReport.platform_fee_collections.find(row=>row.owner_id===ownerId);
  assert.equal(reopened.received_amount_usd,'0.1000');
  assert.equal(reopened.pending_amount_usd,'0.1000');

  assert.equal((await confirm(later.id,quote(initial))).status,409);
  assert.equal((await confirm(later.id,{...quote(later),pending_amount_usd:'0.2000'})).status,409);
  const results=await Promise.all([confirm(later.id,quote(later)),confirm(later.id,quote(later))]);
  assert.deepEqual(results.map(result=>result.status).sort(),[200,409]);

  const updated=await collection();
  assert.equal(updated.status,'received');
  assert.equal(updated.received_subscriber_count,2);
  assert.equal(updated.received_amount_usd,'0.2000');
  assert.equal(updated.pending_amount_usd,'0.0000');
  const paid=await h.db.query('SELECT subscriber_id FROM platform_fee_received_subscribers WHERE collection_id=? ORDER BY subscriber_id',[later.id]);
  assert.deepEqual(paid.map(row=>row.subscriber_id),[first.subscriber_id,second.subscriber_id]);
  const audit=await h.db.query("SELECT details_json FROM audit_logs WHERE action='PLATFORM_FEE_CONFIRMED' AND entity_id=? ORDER BY id",[String(later.id)]);
  assert.deepEqual(audit.map(row=>row.details_json),[
    {amount_usd:.10,subscriber_count:1},{amount_usd:.10,subscriber_count:1},
  ]);
  const report=h.expectStatus(await ctx.call('GET',`/api/admin/reports/summary?${period}`,{token:ctx.adminToken}),200);
  const reported=report.platform_fee_collections.find(row=>row.owner_id===ownerId);
  assert.equal(reported.received_amount_usd,'0.2000');
  assert.equal(reported.pending_amount_usd,'0.0000');
});

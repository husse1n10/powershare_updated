'use strict';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const h=require('./helpers');
let ctx,A,B;
before(async()=>{ctx=await h.startServer();A=await h.createTenant(ctx,'regA');B=await h.createTenant(ctx,'regB');});
after(()=>h.stopServer(ctx));
const requestBody=(patch={})=>({full_name:'New Subscriber',username:'reg'+h.uid(),password:h.PASSWORD,phone:'+96171123456',generator_id:A.generator.id,location_address:'Beirut, building 12',...patch});
async function apply(patch={}){
  const body=requestBody(patch);
  const {generator_id,plan_id=generator_id===B.generator.id?B.plan.id:A.plan.id,location_address,...account}=body;
  const user=h.expectStatus(await ctx.call('POST','/api/auth/register',{body:account}),201,'register account without a provider');
  const token=await ctx.login(body.username);
  h.expectStatus(await ctx.call('POST','/api/subscriber/registration-application',{token,body:{generator_id,plan_id,location_address}}),201,'choose plan after login');
  return {body,user,token,id:user.application.id};
}
const assign=(a,body={},token=A.token)=>ctx.call('PUT',`/api/owner/registration-applications/${a.id}/assign-meter`,{token,body:{plan_id:A.plan.id,meter_number:'M'+h.uid(),...body}});

test('QA-LIVE-REG-009 account registration does not require any available destination',async()=>{
  const {generator_id,location_address,...body}=requestBody({role:'admin'});
  const user=h.expectStatus(await ctx.call('POST','/api/auth/register',{body}),201);
  assert.equal(user.role,'subscriber');assert.equal(user.application.status,'unselected');
  const token=await ctx.login(body.username);
  const dashboard=h.expectStatus(await ctx.call('GET','/api/subscriber/dashboard',{token}),200);
  assert.equal(dashboard.subscription,null);assert.equal(dashboard.registration_application.status,'unselected');assert.equal(dashboard.registration_application.generator_id,null);
  assert.equal((await ctx.call('POST','/api/subscriber/registration-application',{body:{generator_id:A.generator.id,location_address:'QA address'}})).status,401);
  assert.equal((await ctx.call('POST','/api/subscriber/registration-application',{token:A.token,body:{generator_id:A.generator.id,location_address:'QA address'}})).status,403);
  const invalid=await ctx.call('POST','/api/subscriber/registration-application',{token,body:{generator_id:2147483647,plan_id:A.plan.id,location_address:'QA address'}});assert.equal(invalid.status,409);
  const still=h.expectStatus(await ctx.call('GET','/api/subscriber/dashboard',{token}),200);assert.equal(still.registration_application.status,'unselected');
  const pending=h.expectStatus(await ctx.call('POST','/api/subscriber/registration-application',{token,body:{generator_id:A.generator.id,plan_id:A.plan.id,location_address:'QA address',user_id:1}}),201);
  assert.equal(pending.user_id,user.id);assert.equal(pending.status,'pending');
});

test('QA-LIVE-REG-010 concurrent provider choices create exactly one pending application',async()=>{
  const {generator_id,location_address,...body}=requestBody();
  const user=h.expectStatus(await ctx.call('POST','/api/auth/register',{body}),201);const token=await ctx.login(body.username);
  const responses=await Promise.all([A,B].map(({generator,plan})=>ctx.call('POST','/api/subscriber/registration-application',{token,body:{generator_id:generator.id,plan_id:plan.id,location_address:'QA selection'}})));
  assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);
  const rows=await h.db.query('SELECT status,generator_id FROM registration_applications WHERE user_id=?',[user.id]);assert.equal(rows.length,1);assert.equal(rows[0].status,'pending');
});

test('QA-LIVE-PASSWORD-001 signup and staff creation enforce the same strong password policy',async()=>{
  for(const password of ['a123','Ab1!xyz','12345678','Pass1234','Aa12345 ','Aa1!'+'x'.repeat(69),null,12345678,{toString:null}]){
    const body=requestBody({username:'weak'+h.uid(),password});
    const rejected=await ctx.call('POST','/api/auth/register',{body});assert.equal(rejected.status,422);
    assert.ok((rejected.data.details||[]).every(detail=>!Object.prototype.hasOwnProperty.call(detail,'value')),'Rejected credentials must not be echoed in validation details');
    assert.equal((await ctx.call('POST','/api/admin/users',{token:ctx.adminToken,body:{...body,role:'owner'}})).status,422);
    assert.equal((await ctx.call('POST','/api/owner/collector/create',{token:A.token,body})).status,422);
  }
  const body=requestBody({password:'Abc123!x'});h.expectStatus(await ctx.call('POST','/api/auth/register',{body}),201);assert.ok(await ctx.login(body.username,body.password));
});

test('QA-LIVE-REG-001 public destinations list contains available generators without user contact details',async()=>{
  const list=h.expectStatus(await ctx.call('GET','/api/auth/registration-destinations'),200);
  assert.ok(list.some(g=>g.id===A.generator.id));
  assert.ok(list.every(g=>!('email' in g)&&!('phone' in g)&&!('password_hash' in g)));
  const gen=h.expectStatus(await ctx.call('POST','/api/owner/generators',{token:A.token,body:{name:'Unavailable',location_name:'Beirut',total_kw:10,status:'inactive'}}),201);
  const next=h.expectStatus(await ctx.call('GET','/api/auth/registration-destinations'),200);
  assert.ok(!next.some(g=>g.id===gen.id));
});
test('QA-LIVE-REG-002 registration creates a login-ready pending account without a meter or profile',async()=>{
  const a=await apply();
  assert.equal(a.user.role,'subscriber');assert.equal(a.user.password_hash,undefined);assert.equal(a.user.application.status,'unselected');
  const [u]=await h.db.query('SELECT is_active,password_hash FROM users WHERE id=?',[a.user.id]);
  assert.equal(u.is_active,1);assert.notEqual(u.password_hash,a.body.password);
  const [count]=await h.db.query('SELECT COUNT(*) n FROM subscriber_profiles WHERE user_id=?',[a.user.id]);assert.equal(h.num(count.n),0);
  const dashboard=h.expectStatus(await ctx.call('GET','/api/subscriber/dashboard',{token:a.token}),200);
  assert.equal(dashboard.subscription,null);assert.equal(dashboard.registration_application.status,'pending');assert.equal(dashboard.registration_application.generator_id,A.generator.id);
  assert.deepEqual(h.expectStatus(await ctx.call('GET','/api/subscriber/bills',{token:a.token}),200),[]);
  assert.equal(h.expectStatus(await ctx.call('GET','/api/auth/me',{token:a.token}),200).id,a.user.id);
});
test('QA-LIVE-REG-003 invalid applications and duplicate credentials create no orphan account',async()=>{
  for(const patch of [{password:'@bad'},{password:'Pass1234'},{phone:'71123456'},{meter_number:'CLIENT-ASSIGNED'}]){
    const body=requestBody(patch);const r=await ctx.call('POST','/api/auth/register',{body});assert.ok([409,422].includes(r.status),JSON.stringify(r.data));
    const [n]=await h.db.query('SELECT COUNT(*) n FROM users WHERE username=?',[body.username]);assert.equal(h.num(n.n),0);
  }
  const a=await apply({email:'reg'+h.uid()+'@example.com'});
  assert.equal((await ctx.call('POST','/api/auth/register',{body:requestBody({username:a.body.username})})).status,409);
  assert.equal((await ctx.call('POST','/api/auth/register',{body:requestBody({email:a.body.email})})).status,409);
});
test('QA-LIVE-REG-004 meter assignment is owner-only and restricted to the requested generator',async()=>{
  const a=await apply();
  assert.equal((await assign(a,{},ctx.adminToken)).status,403);
  assert.equal((await assign(a,{},a.token)).status,403);
  assert.equal((await assign(a,{},null)).status,401);
  const removedPath='/api/admin/registration-applications';
  assert.equal((await ctx.call('GET',removedPath,{token:ctx.adminToken})).status,404);
  assert.equal((await ctx.call('GET',`${removedPath}/${a.id}`,{token:ctx.adminToken})).status,404);
  assert.equal((await ctx.call('PUT',`${removedPath}/${a.id}/assign-meter`,{token:ctx.adminToken,body:{plan_id:A.plan.id,meter_number:'DENIED'}})).status,404);
  const wrong=await assign(a,{plan_id:B.plan.id});assert.equal(wrong.status,422);assert.equal(wrong.data.code,'APPLICATION_PLAN_MISMATCH');
  const [pending]=await h.db.query('SELECT status,subscriber_id FROM registration_applications WHERE id=?',[a.id]);assert.equal(pending.status,'pending');assert.equal(pending.subscriber_id,null);
  const meter='OK'+h.uid();const result=h.expectStatus(await assign(a,{meter_number:meter,initial_kwh_consumed:120}),200);
  const dashboard=h.expectStatus(await ctx.call('GET','/api/subscriber/dashboard',{token:a.token}),200);
  assert.equal(dashboard.subscription.meter_number,meter);assert.equal(dashboard.subscription.plan_id,A.plan.id);assert.equal(dashboard.subscription.user_id,a.user.id);
  assert.equal(dashboard.subscription.initial_kwh_consumed,'120.00');
  const other=h.expectStatus(await ctx.call('GET','/api/owner/subscribers',{token:B.token}),200);assert.ok(!other.some(s=>s.subscriber_id===result.subscriber_id));
  const notices=h.expectStatus(await ctx.call('GET','/api/notifications',{token:a.token}),200);assert.ok(JSON.stringify(notices).includes(meter));
});
test('QA-LIVE-REG-005 normalized duplicate meters and repeat assignments are rejected without partial profiles',async()=>{
  const existing=await h.createSubscriber(ctx,A,{meter:'DUP-'+h.uid()});const a=await apply();
  const r=await assign(a,{meter_number:existing.meter_number.replace(/-/g,'')});assert.equal(r.status,409);assert.equal(r.data.code,'METER_NUMBER_IN_USE');
  const [n]=await h.db.query('SELECT COUNT(*) n FROM subscriber_profiles WHERE user_id=?',[a.user.id]);assert.equal(h.num(n.n),0);
  const responses=await Promise.all([assign(a),assign(a)]);assert.deepEqual(responses.map(x=>x.status).sort(),[200,409]);
  const [counts]=await h.db.query('SELECT COUNT(*) n FROM subscriber_profiles WHERE user_id=?',[a.user.id]);assert.equal(h.num(counts.n),1);
});
test('QA-LIVE-REG-006 concurrent duplicate registration yields one complete account/application pair',async()=>{
  const body=requestBody();const results=await Promise.all([1,2].map(()=>ctx.call('POST','/api/auth/register',{body})));
  assert.deepEqual(results.map(x=>x.status).sort(),[201,409]);
  const [n]=await h.db.query('SELECT COUNT(*) n FROM users u JOIN registration_applications a ON a.user_id=u.id WHERE u.username=?',[body.username]);assert.equal(h.num(n.n),1);
});
test('QA-LIVE-REG-007 destination deactivation after registration leaves the application pending',async()=>{
  const gen=h.expectStatus(await ctx.call('POST','/api/owner/generators',{token:A.token,body:{name:'Closing area',location_name:'Beirut',total_kw:10}}),201);
  const plan=h.expectStatus(await ctx.call('POST','/api/owner/plans',{token:A.token,body:{generator_id:gen.id,name:'Closing area plan',ampere:5}}),201);
  const a=await apply({generator_id:gen.id,plan_id:plan.id});
  h.expectStatus(await ctx.call('DELETE',`/api/owner/generators/${gen.id}`,{token:A.token}),200);
  const r=await assign(a,{plan_id:plan.id});assert.equal(r.status,409);assert.equal(r.data.code,'DESTINATION_UNAVAILABLE');
  const [row]=await h.db.query('SELECT status,subscriber_id FROM registration_applications WHERE id=?',[a.id]);assert.equal(row.status,'pending');assert.equal(row.subscriber_id,null);
});

test('available plans can be selected and the owner must activate the requested plan',async()=>{
  const alternate=h.expectStatus(await ctx.call('POST','/api/owner/plans',{token:A.token,body:{generator_id:A.generator.id,name:'Family',ampere:15}}),201);
  const archived=h.expectStatus(await ctx.call('POST','/api/owner/plans',{token:A.token,body:{generator_id:A.generator.id,name:'Archived',ampere:20}}),201);
  h.expectStatus(await ctx.call('DELETE',`/api/owner/plans/${archived.id}`,{token:A.token}),200);
  const {generator_id,location_address,...account}=requestBody();
  const user=h.expectStatus(await ctx.call('POST','/api/auth/register',{body:account}),201);
  const token=await ctx.login(account.username);
  const destinations=h.expectStatus(await ctx.call('GET','/api/subscriber/registration-destinations',{token}),200);
  assert.deepEqual(destinations.find(g=>g.id===generator_id).plans.map(p=>p.id),[A.plan.id,alternate.id]);
  assert.ok(destinations.find(g=>g.id===B.generator.id).plans.some(p=>p.id===B.plan.id));
  const submit=plan_id=>ctx.call('POST','/api/subscriber/registration-application',{token,body:{generator_id,plan_id,location_address}});
  for(const invalid of [undefined,archived.id,B.plan.id]) h.expectStatus(await submit(invalid),422);
  const pending=h.expectStatus(await submit(alternate.id),201);
  assert.equal(pending.requested_plan_id,alternate.id);
  assert.equal(pending.requested_plan_name,'Family');
  const ownerDetail=h.expectStatus(await ctx.call('GET',`/api/owner/registration-applications/${pending.id}`,{token:A.token}),200);
  assert.equal(ownerDetail.application.requested_plan_id,alternate.id);
  h.expectStatus(await assign({id:user.application.id}),422,'reject a different plan from the same generator');
  h.expectStatus(await assign({id:user.application.id},{plan_id:alternate.id}),200);
  const dashboard=h.expectStatus(await ctx.call('GET','/api/subscriber/dashboard',{token}),200);
  assert.equal(dashboard.subscription.plan_id,alternate.id);
});

test('owners can still assign a plan to a pending application submitted before plan selection existed',async()=>{
  const a=await apply();
  await h.db.query('UPDATE registration_applications SET requested_plan_id=NULL WHERE id=?',[a.id]);
  h.expectStatus(await assign(a),200);
});

test('QA-LIVE-REG-008 responsible owner can review and assign; other owners and non-staff cannot',async()=>{
  const a=await apply();const b=await apply({generator_id:B.generator.id});
  const ownPath='/api/owner/registration-applications';
  const list=h.expectStatus(await ctx.call('GET',ownPath,{token:A.token}),200);
  assert.ok(list.some(x=>x.id===a.id));assert.ok(!list.some(x=>x.id===b.id));
  const ownedGenerators=await h.db.query('SELECT g.id FROM generators g JOIN generator_owners go ON go.id=g.owner_id WHERE go.user_id=?',[A.userId]);
  for(const status of ['assigned','all']){
    const filtered=h.expectStatus(await ctx.call('GET',ownPath+'?status='+status,{token:A.token}),200);
    assert.ok(filtered.every(x=>ownedGenerators.some(g=>g.id===x.generator_id)));
  }
  const detail=h.expectStatus(await ctx.call('GET',`${ownPath}/${a.id}`,{token:A.token}),200);
  assert.ok(detail.plans.some(p=>p.id===A.plan.id));assert.ok(!detail.plans.some(p=>p.id===B.plan.id));
  assert.equal((await ctx.call('GET',`${ownPath}/${b.id}`,{token:A.token})).status,404);
  assert.equal((await ctx.call('PUT',`${ownPath}/${b.id}/assign-meter`,{token:A.token,body:{meter_number:'OTHER'+h.uid(),plan_id:B.plan.id}})).status,404);
  assert.equal((await ctx.call('PUT',`${ownPath}/${a.id}/assign-meter`,{token:A.token,body:{meter_number:'WRONG'+h.uid(),plan_id:B.plan.id}})).status,422);
  const collector=await h.createCollector(ctx,A);
  for(const token of [a.token,collector.token]){
    assert.equal((await ctx.call('GET',ownPath,{token})).status,403);
    assert.equal((await ctx.call('PUT',`${ownPath}/${a.id}/assign-meter`,{token,body:{meter_number:'DENIED',plan_id:A.plan.id}})).status,403);
  }
  const notices=h.expectStatus(await ctx.call('GET','/api/notifications',{token:A.token}),200);
  assert.ok(JSON.stringify(notices).includes('/owner/applications'));
  const meter='OWNER'+h.uid();
  h.expectStatus(await ctx.call('PUT',`${ownPath}/${a.id}/assign-meter`,{token:A.token,body:{meter_number:meter,plan_id:A.plan.id}}),200);
  const [saved]=await h.db.query('SELECT assigned_by,status FROM registration_applications WHERE id=?',[a.id]);
  assert.equal(saved.assigned_by,A.userId);assert.equal(saved.status,'assigned');
  const dashboard=h.expectStatus(await ctx.call('GET','/api/subscriber/dashboard',{token:a.token}),200);
  assert.equal(dashboard.subscription.meter_number,meter);
});

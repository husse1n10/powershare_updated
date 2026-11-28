'use strict';
const {test,after,before,mock}=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const Stripe=require('stripe');
const h=require('./helpers');
const gateway=require('../../DAL/providers/stripeGateway');

const signingSecret=randomBytes(32).toString('hex');
const sessions=new Map();
let refunds=0;
let ctx,tenant,first,second;

before(async()=>{
  delete process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_WEBHOOK_SECRET=signingSecret;
  mock.method(gateway,'assertConfigured',()=>{});
  mock.method(gateway,'create',async checkout=>{
    const sessionId=`cs_test_${checkout.id.replaceAll('-','')}`;
    if(!sessions.has(sessionId)){
      sessions.set(sessionId,{
        id:sessionId,client_reference_id:checkout.id,mode:'payment',livemode:false,status:'open',
        payment_status:'unpaid',amount_total:checkout.amount_cents,currency:'usd',
        metadata:{integration:'powershare',bill_id:String(checkout.bill_id),subscriber_user_id:String(checkout.subscriber_user_id)},
        url:`https://checkout.stripe.com/c/pay/${sessionId}`,
      });
    }
    return sessions.get(sessionId);
  });
  mock.method(gateway,'retrieve',async id=>sessions.get(id));
  mock.method(gateway,'refund',async()=>{refunds++;});
  ctx=await h.startServer();
  tenant=await h.createTenant(ctx,'stripe');
  async function invoice(){
    const subscriber=await h.createSubscriber(ctx,tenant,{fixedUsd:10});
    const account=await h.createSubscriberAccount(ctx,tenant,subscriber);
    const bill=await h.generateBill(ctx,tenant.token,{subscription_id:subscriber.subscription_id,month:1,year:2026});
    return {account,bill};
  }
  first=await invoice();
  second=await invoice();
});
after(async()=>{mock.restoreAll();await h.stopServer(ctx);});

function start(fixture){
  return ctx.call('POST',`/api/subscriber/bills/${fixture.bill.id}/stripe-checkout`,{
    token:fixture.account.token,body:{amount_usd:.50},
  });
}
function confirm(session,account){
  return ctx.call('POST','/api/subscriber/stripe-checkouts/confirm',{token:account.token,body:{session_id:session.id}});
}
function complete(session){
  Object.assign(session,{payment_status:'paid',status:'complete',payment_intent:`pi_${session.id.slice(8)}`});
}
function webhook(session,{valid=true}={}){
  const payload=JSON.stringify({type:'checkout.session.completed',livemode:false,data:{object:session}});
  const signature=Stripe.webhooks.generateTestHeaderString({payload,secret:valid?signingSecret:'different-secret'});
  return fetch(ctx.base+'/api/stripe/webhook',{method:'POST',body:payload,headers:{
    'Content-Type':'application/json','Stripe-Signature':signature,
  }});
}

test('Stripe uses the stored bill balance and records a verified payment once across the return and webhook',async()=>{
  const opened=await Promise.all([start(first),start(first)]);
  const {url}=h.expectStatus(opened[0],200);
  assert.equal(h.expectStatus(opened[1],200).url,url);
  const session=sessions.get(url.split('/').at(-1));
  assert.equal(session.amount_total,1000);
  assert.deepEqual(h.expectStatus(await confirm(session,first.account),200),{status:'pending'});
  assert.equal((await confirm(session,second.account)).status,404);
  assert.equal((await webhook(session,{valid:false})).status,400);
  assert.equal((await h.db.query('SELECT id FROM payments WHERE bill_id=?',[first.bill.id])).length,0);

  complete(session);
  const [returnResult,eventResult]=await Promise.all([confirm(session,first.account),webhook(session)]);
  assert.deepEqual(h.expectStatus(returnResult,200),{status:'paid'});
  assert.equal(eventResult.status,204);
  assert.equal((await webhook(session)).status,204);
  const payments=await h.db.query('SELECT payment_method,amount_usd FROM payments WHERE bill_id=?',[first.bill.id]);
  assert.equal(payments.length,1);
  assert.equal(payments[0].payment_method,'stripe');
  assert.equal(Number(payments[0].amount_usd),10);
  const bill=await h.db.queryOne('SELECT status,remaining_balance_usd FROM bills WHERE id=?',[first.bill.id]);
  assert.equal(bill.status,'paid');
  assert.equal(Number(bill.remaining_balance_usd),0);
});

test('Stripe requests a refund if cash was already collected while Checkout was open',async()=>{
  const {url}=h.expectStatus(await start(second),200);
  const session=sessions.get(url.split('/').at(-1));
  h.expectStatus(await ctx.call('PUT',`/api/owner/bills/${second.bill.id}/pay`,{token:tenant.token,body:{}}),200);
  complete(session);
  assert.deepEqual(h.expectStatus(await confirm(session,second.account),200),{status:'refunded'});
  assert.equal((await webhook(session)).status,204);
  assert.equal(refunds,1);
  const payments=await h.db.query('SELECT payment_method FROM payments WHERE bill_id=?',[second.bill.id]);
  assert.deepEqual(payments.map(payment=>payment.payment_method),['cash']);
});

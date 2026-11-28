'use strict';
const Stripe=require('stripe');
const AppError=require('../../utils/AppError');

const sessionPattern=/^cs_test_[A-Za-z0-9]{1,247}$/;
const integration='powershare';

function testKey(){
  const key=process.env.STRIPE_SECRET_KEY;
  if(!/^[sr]k_test_[A-Za-z0-9]{13,}$/.test(key||'')){
    throw new AppError('Stripe test payments are not configured.',503,'STRIPE_UNAVAILABLE');
  }
  return key;
}

function client(){return new Stripe(testKey(),{timeout:12000,maxNetworkRetries:1});}

function appOrigin(){
  try{
    const url=new URL(process.env.STRIPE_PUBLIC_BASE_URL||process.env.FRONTEND_ORIGIN||'http://localhost:3000');
    const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    if((url.protocol==='https:'||(url.protocol==='http:'&&loopback))&&url.pathname==='/'&&!url.search&&!url.hash&&!url.username&&!url.password)return url.origin;
  }catch(_){}
  throw new AppError('Stripe test checkout needs a valid application URL.',503,'STRIPE_UNAVAILABLE');
}

function assertConfigured(){testKey();appOrigin();}

async function call(action){
  const stripe=client();
  try{return await action(stripe);}
  catch(error){
    if(error.code==='resource_missing')throw new AppError('Stripe test checkout was not found.',404,'CHECKOUT_NOT_FOUND');
    throw new AppError('Stripe test checkout is temporarily unavailable. Please try again.',502,'STRIPE_REQUEST_FAILED');
  }
}

function create(checkout){
  const billsUrl=`${appOrigin()}/subscriber/bills`;
  return call(stripe=>stripe.checkout.sessions.create({
    mode:'payment',
    payment_method_types:['card'],
    wallet_options:{link:{display:'never'}},
    adaptive_pricing:{enabled:false},
    client_reference_id:checkout.id,
    expires_at:checkout.expires_at,
    success_url:`${billsUrl}?stripe_session={CHECKOUT_SESSION_ID}`,
    cancel_url:`${billsUrl}?stripe_cancelled=1`,
    metadata:{integration,bill_id:String(checkout.bill_id),subscriber_user_id:String(checkout.subscriber_user_id)},
    line_items:[{quantity:1,price_data:{currency:'usd',unit_amount:checkout.amount_cents,product_data:{name:'PowerShare invoice'}}}],
  },{idempotencyKey:`powershare-checkout-${checkout.id}`}));
}

function retrieve(sessionId){
  if(!sessionPattern.test(sessionId))throw new AppError('Invalid Stripe test checkout reference.',422,'INVALID_CHECKOUT');
  return call(stripe=>stripe.checkout.sessions.retrieve(sessionId));
}

function checkoutUrl(session){
  try{
    const url=new URL(session.url);
    if(url.origin==='https://checkout.stripe.com'&&!url.username&&!url.password)return url.href;
  }catch(_){}
  throw new AppError('Stripe returned an invalid checkout URL.',502,'STRIPE_REQUEST_FAILED');
}

async function refund(checkout,session){
  const refund=await call(stripe=>stripe.refunds.create({payment_intent:session.payment_intent},{
    idempotencyKey:`powershare-refund-${checkout.id}`,
  }));
  if(!['succeeded','pending'].includes(refund.status))throw new AppError('Stripe has not accepted the test refund.',502,'STRIPE_REFUND_FAILED');
}

function verifyEvent(body,signature){
  const secret=process.env.STRIPE_WEBHOOK_SECRET;
  if(!secret)throw new AppError('Stripe webhook signing is not configured.',503,'STRIPE_UNAVAILABLE');
  try{return Stripe.webhooks.constructEvent(body,signature,secret);}
  catch(_){throw new AppError('Invalid Stripe webhook signature.',400,'INVALID_STRIPE_SIGNATURE');}
}

module.exports={assertConfigured,create,retrieve,checkoutUrl,refund,verifyEvent,sessionPattern,integration};

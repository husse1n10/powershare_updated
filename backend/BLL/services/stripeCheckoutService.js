'use strict';
const {randomUUID}=require('node:crypto');
const checkoutRepo=require('../../DAL/repositories/stripeCheckoutRepository');
const billingRepo=require('../../DAL/repositories/billingRepository');
const adminRepo=require('../../DAL/repositories/adminRepository');
const auditRepo=require('../../DAL/repositories/auditRepository');
const gateway=require('../../DAL/providers/stripeGateway');
const {payBill}=require('./billingService');
const {ensureBillPayable}=require('../domain/financialIntegrityRules');
const {isFeatureEnabled}=require('../domain/featureFlagRules');
const AppError=require('../../utils/AppError');

const payableStatuses=['unpaid','partially_paid'];
const uuidPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const seconds=()=>Math.floor(Date.now()/1000);
const balanceCents=bill=>Math.round(Number(bill.remaining_balance_usd)*100);
const missing=()=>new AppError('Stripe test checkout not found.',404,'CHECKOUT_NOT_FOUND');

function verifySession(checkout,session){
  if(!gateway.sessionPattern.test(session.id)||session.livemode!==false||session.mode!=='payment'
    ||session.client_reference_id!==checkout.id||session.metadata?.integration!==gateway.integration
    ||session.metadata.bill_id!==String(checkout.bill_id)||session.metadata.subscriber_user_id!==String(checkout.subscriber_user_id)
    ||session.currency!=='usd'||session.amount_total!==Number(checkout.amount_cents)
    ||(checkout.session_id&&session.id!==checkout.session_id)){
    throw missing();
  }
}

async function refund(checkout,session){
  const current=await checkoutRepo.beginRefund(checkout.id);
  if(current.status==='paid')return {status:'paid'};
  if(current.status!=='refunded'){
    await gateway.refund(current,session);
    await checkoutRepo.finishRefund(checkout.id);
  }
  return {status:'refunded'};
}

async function reconcile(checkout,session){
  verifySession(checkout,session);
  if(!checkout.session_id){
    checkout=await checkoutRepo.bindSession(checkout.id,session.id);
    verifySession(checkout,session);
  }
  if(checkout.status==='paid'||checkout.status==='refunded')return {status:checkout.status};
  if(session.status==='expired'){
    await checkoutRepo.expire(checkout.id);
    return {status:'expired'};
  }
  if(session.status!=='complete'||session.payment_status!=='paid'||typeof session.payment_intent!=='string')return {status:'pending'};
  if(checkout.status==='refund_pending')return refund(checkout,session);
  const bill=await billingRepo.getBillBySubscriberUser(checkout.subscriber_user_id,checkout.bill_id);
  if(!bill||!payableStatuses.includes(bill.status)||balanceCents(bill)!==Number(checkout.amount_cents))return refund(checkout,session);
  try{
    const result=await payBill({bill:{...bill,subscriber_user_id:checkout.subscriber_user_id},
      userId:checkout.subscriber_user_id,amountUsd:checkout.amount_cents/100,paymentMethod:'stripe',
      transactionReference:session.payment_intent,checkoutId:checkout.id});
    if(result.created){
      await auditRepo.log({user_id:checkout.subscriber_user_id, action:'STRIPE_TEST_PAYMENT_RECORDED',
        entity_type:'bill',entity_id:bill.id,details:{payment_id:result.payment_id,amount_usd:result.paymentAmountUsd}});
    }
    return {status:result.checkout_status};
  }catch(error){
    if(error.code!=='PAYMENT_CONFLICT')throw error;
    const latest=await checkoutRepo.get(checkout.id);
    const currentBill=await billingRepo.getBillBySubscriberUser(checkout.subscriber_user_id,checkout.bill_id);
    if(latest.status==='paid')return {status:'paid'};
    if(!currentBill||!payableStatuses.includes(currentBill.status)||balanceCents(currentBill)!==Number(checkout.amount_cents))return refund(latest,session);
    throw error;
  }
}

async function start(userId,billId){
  let bill=await billingRepo.getBillBySubscriberUser(userId,billId);
  if(!bill)throw new AppError('Bill not found',404,'BILL_NOT_FOUND');
  if(!isFeatureEnabled(await adminRepo.getSettingValue('simulated_online_payment_enabled'),true)){
    throw new AppError('Stripe test payments are disabled.',403,'STRIPE_DISABLED');
  }
  gateway.assertConfigured();
  let checkout=await checkoutRepo.getOpen(bill.id);
  if(checkout&&Number(checkout.subscriber_user_id)!==Number(userId))throw missing();
  if(checkout?.session_id){
    const session=await gateway.retrieve(checkout.session_id);
    verifySession(checkout,session);
    if(session.status==='open'&&payableStatuses.includes(bill.status)&&balanceCents(bill)===checkout.amount_cents){
      return {url:gateway.checkoutUrl(session)};
    }
    if(session.status==='open')throw new AppError('The balance changed while another checkout was open. Try again after that checkout expires.',409,'CHECKOUT_OPEN');
    await reconcile(checkout,session);
    checkout=null;
    bill=await billingRepo.getBillBySubscriberUser(userId,billId);
    if(!bill)throw new AppError('Bill not found',404,'BILL_NOT_FOUND');
  }
  if(checkout&&checkout.expires_at<=seconds()){
    await checkoutRepo.expire(checkout.id);
    checkout=null;
  }
  ensureBillPayable(bill);
  const cents=balanceCents(bill);
  if(!Number.isSafeInteger(cents)||cents<50||cents>99_999_999){
    throw new AppError('Stripe test checkout supports USD balances from $0.50 to $999,999.99.',422,'INVALID_STRIPE_AMOUNT');
  }
  if(!checkout){
    checkout=await checkoutRepo.reserve({id:randomUUID(),bill_id:bill.id,subscriber_user_id:userId,
      amount_cents:cents,expires_at:seconds()+3600});
    const currentBill=await billingRepo.getBillBySubscriberUser(userId,billId);
    if(!currentBill||!payableStatuses.includes(currentBill.status)||balanceCents(currentBill)!==cents){
      throw new AppError('The invoice balance changed. Reload the invoice and try again.',409,'PAYMENT_CONFLICT');
    }
  }
  if(!checkout||Number(checkout.subscriber_user_id)!==Number(userId)||checkout.amount_cents!==cents
    ||(!checkout.session_id&&checkout.expires_at<=seconds()+1800)){
    throw new AppError('An existing Stripe test checkout is still being resolved. Reload the invoice or try again later.',409,'CHECKOUT_OPEN');
  }
  const session=checkout.session_id?await gateway.retrieve(checkout.session_id):await gateway.create(checkout);
  verifySession(checkout,session);
  if(!checkout.session_id)verifySession(await checkoutRepo.bindSession(checkout.id,session.id),session);
  if(session.status==='open')return {url:gateway.checkoutUrl(session)};
  return reconcile(checkout,session);
}

async function confirm(userId,sessionId){
  const existing=await checkoutRepo.getBySession(sessionId);
  if(existing&&Number(existing.subscriber_user_id)!==Number(userId))throw missing();
  const session=await gateway.retrieve(sessionId);
  const checkout=existing||(uuidPattern.test(session.client_reference_id)&&await checkoutRepo.get(session.client_reference_id));
  if(!checkout||Number(checkout.subscriber_user_id)!==Number(userId))throw missing();
  return reconcile(checkout,session);
}

async function handleWebhook(body,signature){
  const event=gateway.verifyEvent(body,signature);
  if(event.livemode||!['checkout.session.completed','checkout.session.expired'].includes(event.type))return;
  const session=event.data.object;
  if(session.metadata?.integration!==gateway.integration||!uuidPattern.test(session.client_reference_id))return;
  const checkout=await checkoutRepo.get(session.client_reference_id);
  if(checkout)await reconcile(checkout,await gateway.retrieve(session.id));
}

module.exports={start,confirm,handleWebhook};

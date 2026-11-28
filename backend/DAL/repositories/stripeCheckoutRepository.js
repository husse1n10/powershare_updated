'use strict';
const {query,queryOne}=require('../database/connection');

function get(id){return queryOne('SELECT * FROM stripe_checkouts WHERE id=?',[id]);}
function getBySession(sessionId){return queryOne('SELECT * FROM stripe_checkouts WHERE session_id=?',[sessionId]);}
function getOpen(billId){return queryOne("SELECT * FROM stripe_checkouts WHERE open_bill_id=?",[billId]);}

async function reserve(checkout){
  try{
    await query('INSERT INTO stripe_checkouts(id,bill_id,subscriber_user_id,amount_cents,expires_at) VALUES (?,?,?,?,?)',
      [checkout.id,checkout.bill_id,checkout.subscriber_user_id,checkout.amount_cents,checkout.expires_at]);
    return checkout;
  }catch(error){
    if(error.code!=='ER_DUP_ENTRY')throw error;
    return getOpen(checkout.bill_id);
  }
}

async function bindSession(id,sessionId){
  await query('UPDATE stripe_checkouts SET session_id=? WHERE id=? AND session_id IS NULL',[sessionId,id]);
  return get(id);
}

async function expire(id){
  await query("UPDATE stripe_checkouts SET status='expired' WHERE id=? AND status='open'",[id]);
}

async function beginRefund(id){
  await query("UPDATE stripe_checkouts SET status='refund_pending' WHERE id=? AND status IN ('open','expired')",[id]);
  return get(id);
}

async function finishRefund(id){
  await query("UPDATE stripe_checkouts SET status='refunded' WHERE id=? AND status='refund_pending'",[id]);
}

module.exports={get,getBySession,getOpen,reserve,bindSession,expire,beginRefund,finishRefund};

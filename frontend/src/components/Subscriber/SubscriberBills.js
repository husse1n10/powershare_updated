import React,{useEffect,useState,useCallback} from 'react';
import {Modal} from 'react-bootstrap';
import {FiEye,FiCreditCard} from 'react-icons/fi';
import {useSearchParams} from 'react-router-dom';
import api from '../../services/api';
import {useLang} from '../../contexts/LangContext';
import InvoicePrint from '../Shared/InvoicePrint';
import DialogNotice, { useDialogSubmission } from '../Shared/DialogNotice';

function statusClass(status){return `badge-${status==='partially_paid'?'unpaid':status}`;}

export default function SubscriberBills(){
  const {t}=useLang();
  const [bills,setBills]=useState([]);
  const [payBill,setPayBill]=useState(null);
  const paymentDialog=useDialogSubmission();
  const openingCheckout=paymentDialog.busy;
  const [confirmingCheckout,setConfirmingCheckout]=useState(false);
  const [params,setParams]=useSearchParams();
  const sessionId=params.get('stripe_session');
  const checkoutCancelled=params.has('stripe_cancelled');
  const [msg,setMsg]=useState(null);
  const [loading,setLoading]=useState(true);
  const [invoice,setInvoice]=useState(null);
  const [invoiceLoading,setInvoiceLoading]=useState(false);

  const load=useCallback(async()=>{
    try{setLoading(true);const r=await api.get('/subscriber/bills');setBills(r.data||[]);}
    catch(err){setMsg({type:'danger',text:err.response?.data?.error||t.failed});}
    finally{setLoading(false);}
  },[t.failed]);

  useEffect(()=>{load();},[load]);

  const showCheckoutStatus=useCallback(async status=>{
    if(status==='paid'){
      await load();
      setMsg({type:'success',text:t.stripePaymentRecorded});
    }else{
      const text=status==='refunded'?t.stripeRefunded:status==='expired'?t.stripeCheckoutExpired:t.stripePaymentPending;
      setMsg({type:'warning',text});
    }
  },[load,t]);

  const confirmCheckout=useCallback(async()=>{
    setConfirmingCheckout(true);
    try{
      const {data}=await api.post('/subscriber/stripe-checkouts/confirm',{session_id:sessionId});
      await showCheckoutStatus(data.status);
      if(data.status!=='pending'&&data.status!=='refund_pending')setParams({}, {replace:true});
    }catch(err){
      setMsg({type:'danger',text:err.response?.data?.error||t.failed});
    }finally{
      setConfirmingCheckout(false);
    }
  },[sessionId,setParams,showCheckoutStatus,t.failed]);

  useEffect(()=>{
    if(sessionId)confirmCheckout();
    else if(checkoutCancelled){
      setMsg({type:'info',text:t.stripeCheckoutCancelled});
      setParams({}, {replace:true});
    }
  },[checkoutCancelled,confirmCheckout,sessionId,setParams,t.stripeCheckoutCancelled]);

  const openInvoice=async billId=>{
    try{
      setInvoiceLoading(true);
      const r=await api.get(`/subscriber/bills/${billId}`);
      setInvoice({bill:r.data?.bill,owner:r.data?.owner});
    }catch(err){setMsg({type:'danger',text:err.response?.data?.error||t.failed});}
    finally{setInvoiceLoading(false);}
  };

  const pay=async e=>{
    e.preventDefault();
    await paymentDialog.submit(async()=>{
      const {data}=await api.post(`/subscriber/bills/${payBill.id}/stripe-checkout`);
      if(data.url){
        window.location.assign(data.url);
        return;
      }
      setPayBill(null);
      await showCheckoutStatus(data.status);
    },t.failed);
  };

  return <div>
    <div className="page-header"><h4 className="page-title">{t.billsInvoices}</h4></div>
    {msg&&<div className={`alert alert-${msg.type}`} role="status">{msg.text}</div>}
    {sessionId&&<button className="btn btn-outline-primary mb-3" onClick={confirmCheckout} disabled={confirmingCheckout}>
      {confirmingCheckout?t.loading:t.checkStripePayment}
    </button>}
    <div className="table-card">
      <div className="table-responsive"><table className="table mb-0">
        <thead><tr><th>{t.invoice}</th><th>{t.period}</th><th>{t.consumption}</th><th>{t.totalTTC}</th><th>{t.remaining}</th><th>{t.status}</th><th>{t.actions}</th></tr></thead>
        <tbody>
          {loading&&<tr><td colSpan="7" className="text-center text-muted p-4">{t.loading}</td></tr>}
          {!loading&&bills.map(b=><tr key={b.id}>
            <td><code>{b.invoice_number}</code></td>
            <td>{b.month}/{b.year}</td>
            <td>{Number(b.kwh_used||0).toFixed(2)} kWh</td>
            <td>${Number(b.amount_due_usd||0).toFixed(2)}</td>
            <td>${Number(b.remaining_balance_usd||0).toFixed(2)}</td>
            <td><span className={statusClass(b.status)}>{b.status}</span></td>
            <td><div className="d-flex gap-2 flex-wrap">
              <button className="btn btn-sm btn-outline-primary" onClick={()=>openInvoice(b.id)} disabled={invoiceLoading}><FiEye/> {t.viewInvoice}</button>
              {['unpaid','partially_paid'].includes(b.status)&&<button className="btn btn-sm btn-primary" onClick={()=>{paymentDialog.setNotice(null);setPayBill(b);}} disabled={openingCheckout||confirmingCheckout}><FiCreditCard/> {t.payByCard}</button>}
            </div></td>
          </tr>)}
          {!loading&&!bills.length&&<tr><td colSpan="7" className="text-center text-muted p-4">{t.noBillsFound}</td></tr>}
        </tbody>
      </table></div>
    </div>

    <Modal show={!!payBill} onHide={()=>{if(!openingCheckout)setPayBill(null);}} centered>
      <form onSubmit={pay}>
        <Modal.Header closeButton={!openingCheckout}><Modal.Title>{t.payByCard}</Modal.Title></Modal.Header>
        <Modal.Body>
          <DialogNotice notice={paymentDialog.notice} />
          <div className="alert alert-info">{t.stripeTestPayment}</div>
          <div>{t.amountUsd} <strong>${Number(payBill?.remaining_balance_usd||0).toFixed(2)}</strong></div>
        </Modal.Body>
        <Modal.Footer>
          <button type="button" className="btn btn-secondary" disabled={openingCheckout} onClick={()=>setPayBill(null)}>{t.cancel}</button>
          <button className="btn btn-primary" disabled={openingCheckout}>{openingCheckout?t.loading:t.continueToStripe}</button>
        </Modal.Footer>
      </form>
    </Modal>

    <Modal show={!!invoice} onHide={()=>setInvoice(null)} size="xl" centered scrollable>
      <Modal.Header closeButton><Modal.Title>{t.viewInvoice}</Modal.Title></Modal.Header>
      <Modal.Body>{invoice?.bill&&invoice?.owner?<InvoicePrint bill={invoice.bill} owner={invoice.owner}/>:<div className="text-muted">{t.loading}</div>}</Modal.Body>
    </Modal>
  </div>;
}

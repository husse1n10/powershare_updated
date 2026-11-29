import React, { useCallback, useEffect, useState } from 'react';
import api from '../../services/api';
import { useLang } from '../../contexts/LangContext';

export default function PendingApplication({ application, onRefresh }) {
  const { t } = useLang();
  const [destinations, setDestinations] = useState([]);
  const [form, setForm] = useState({plan_id:'',location_address:''});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const unselected = application.status === 'unselected';
  const destination = destinations.find(g => g.plans.some(p => String(p.id) === form.plan_id));
  const load = useCallback(async () => {
    setLoading(true); setLoadError('');
    try { const {data} = await api.get('/subscriber/registration-destinations'); setDestinations(data); }
    catch (_) { setLoadError(t.loadApplicationPlansFailed); }
    finally { setLoading(false); }
  }, [t.loadApplicationPlansFailed]);
  useEffect(() => { if (unselected) load(); }, [unselected, load]);
  const apply = async event => {
    event.preventDefault();
    if (busy || !destination) return;
    setBusy(true); setError('');
    try {
      await api.post('/subscriber/registration-application', {...form, generator_id:destination.id, plan_id:Number(form.plan_id)});
      await onRefresh();
    } catch (err) {
      const failure = err.response?.data;
      if (['APPLICATION_PLAN_MISMATCH','DESTINATION_UNAVAILABLE'].includes(failure?.code)) {
        setError(t.applicationPlanUnavailable);
        setForm(f=>({...f,plan_id:''}));
        await load();
      } else setError(failure?.error || t.failed);
    }
    finally { setBusy(false); }
  };
  const destinationLabel = g => [g.location_name,g.name,g.provider_name].filter(Boolean).join(' — ');
  if (unselected) return <div>
    <div className="page-header"><h4 className="page-title">{t.choosePlan}</h4></div>
    <p className="alert alert-info">{t.chooseApplicationPlanInfo}</p>
    {(loadError || error) && <div role="alert" className="alert alert-danger">{loadError || error}</div>}
    {loading ? <div className="spinner-border" role="status"/> : (loadError || !destinations.length) ? <div className="table-card p-3">
      {!loadError && <p>{t.noAvailableApplicationPlans}</p>}
      <button type="button" className="btn btn-outline-primary" onClick={load}>{t.refreshStatus}</button>
    </div> : <form className="table-card p-3" onSubmit={apply}>
      <fieldset className="mb-3" disabled={busy}>
        <legend className="form-label">{t.availableApplicationPlans}</legend>
        {destinations.map(generator => {
          const headingId = `application-generator-${generator.id}`;
          return <div className="application-plan-group" key={generator.id}>
            <h5 className="application-plan-heading" id={headingId}>{destinationLabel(generator)}</h5>
            <div className="application-plan-options">
              {generator.plans.map(plan => {
                const planId = String(plan.id);
                const selected = form.plan_id === planId;
                return <label className={`application-plan-option${selected ? ' selected' : ''}`} key={plan.id}>
                  <input type="radio" name="plan_id" value={planId} checked={selected} required
                    aria-describedby={headingId} onChange={() => setForm(f => ({ ...f, plan_id: planId }))} />
                  <span>
                    <strong>{plan.name}</strong>
                    <small><bdi>{Number(plan.ampere)} A</bdi></small>
                  </span>
                </label>;
              })}
            </div>
          </div>;
        })}
      </fieldset>
      <div className="mb-3"><label htmlFor="application-address" className="form-label">{t.installationAddress}</label><input id="application-address" className="form-control" required disabled={busy} minLength={2} maxLength={400} autoComplete="street-address" value={form.location_address} onChange={e=>setForm({...form,location_address:e.target.value})}/></div>
      <button className="btn btn-primary" disabled={busy || !destination}>{busy?t.saving:t.submitApplication}</button>
    </form>}
  </div>;
  return <div>
    <div className="page-header"><h4 className="page-title">{t.subscriberDashboard}</h4></div>
    <div role="status" className="alert alert-info d-block"><h5>{t.pendingMeterAssignment}</h5><p className="mb-0">{t.pendingApplicationInfo}</p></div>
    <div className="table-card p-3">
      <h5>{t.applicationDetails}</h5>
      <p><strong>{t.requestedGenerator}:</strong> {application.generator_name}</p>
      {application.requested_plan_id && <p><strong>{t.requestedPlan}:</strong> {application.requested_plan_name} ({Number(application.requested_plan_ampere)} A)</p>}
      <p><strong>{t.serviceArea}:</strong> {application.location_name}</p>
      <p><strong>{t.applicationProvider}:</strong> {application.provider_name || '—'}</p>
      <p><strong>{t.installationAddress}:</strong> {application.location_address}</p>
      <button type="button" className="btn btn-primary" onClick={onRefresh}>{t.refreshStatus}</button>
    </div>
  </div>;
}

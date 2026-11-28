import React, { useEffect, useState } from 'react';
import { FiSearch } from 'react-icons/fi';
import { useLang } from '../../contexts/LangContext';
import api from '../../services/api';
import { auditActorLabel } from '../../utils/auditActor';
import UiText from '../Shared/UiText';

export default function AdminAudit() {
  const { t } = useLang();
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const term = search.trim();

  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    setErr('');

    async function load() {
      try {
        const response = await api.get('/admin/audit-logs', {
          params: { limit: 300, ...(term && { search: term }) },
          signal: request.signal,
        });
        if (!request.signal.aborted) setRows(response.data || []);
      } catch (error) {
        if (!request.signal.aborted) setErr(error.response?.data?.error || t.failed);
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    }

    const timer = term ? setTimeout(load, 250) : undefined;
    if (!term) load();
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [term, t.failed]);

  return <div>
    {err && <div className="alert alert-danger" role="alert">{err}</div>}
    <div className="table-card">
      <div className="card-header-row">
        <div className="search-wrap audit-search">
          <span className="search-icon" aria-hidden="true"><FiSearch /></span>
          <input
            type="search"
            className="form-control"
            aria-label={t.searchAuditLog}
            placeholder={t.searchAuditLog}
            maxLength={150}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
      </div>
      <div className="table-responsive">
        <table className="table table-hover mb-0" aria-busy={loading}>
          <thead><tr>
            <th><UiText>Date</UiText></th>
            <th><UiText>User</UiText></th>
            <th><UiText>Action</UiText></th>
            <th><UiText>Entity</UiText></th>
            <th><UiText>Route</UiText></th>
            <th><UiText>IP</UiText></th>
          </tr></thead>
          <tbody>
            {!loading && !err && rows.map(row => <tr key={row.id}>
              <td><bdi>{new Date(row.created_at).toLocaleString()}</bdi></td>
              <td>{auditActorLabel(row)}</td>
              <td><code className="text-nowrap" dir="ltr">{row.action}</code></td>
              <td>{row.entity_type || '—'} {row.entity_id ? `#${row.entity_id}` : ''}</td>
              <td>{row.method} {row.route}</td>
              <td>{row.ip_address || '—'}</td>
            </tr>)}
            {loading && <tr><td colSpan="6" className="text-center text-muted p-4">{t.loading}</td></tr>}
            {!loading && !err && !rows.length && <tr><td colSpan="6" className="text-center text-muted p-4">
              {term ? t.noMatchingAuditRecords : <UiText>No audit records.</UiText>}
            </td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  </div>;
}

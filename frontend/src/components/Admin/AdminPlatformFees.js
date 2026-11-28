import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FiCheck, FiSearch } from 'react-icons/fi';
import api from '../../services/api';
import { useConfirmDialog } from '../../contexts/ConfirmDialogContext';
import { useLang } from '../../contexts/LangContext';
import { MONTHS_AR, MONTHS_EN } from '../../i18n';
import { formatDateTimeUtcPlus2, getCurrentMonthYearUtcPlus2 } from '../../utils/timezone';
import UiText from '../Shared/UiText';
import AdminPeriodPicker from './AdminPeriodPicker';

const formatFee = value => `$${Number(value || 0).toFixed(4)}`;
const periodValue = (value, fallback, min, max) => {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
};

export default function AdminPlatformFees() {
  const { lang, t } = useLang();
  const confirm = useConfirmDialog();
  const [params, setParams] = useSearchParams();
  const current = getCurrentMonthYearUtcPlus2();
  const month = periodValue(params.get('month'), current.month, 1, 12);
  const year = periodValue(params.get('year'), current.year, 2020, 2200);
  const months = lang === 'ar' ? MONTHS_AR : MONTHS_EN;
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState(null);
  const [confirmingId, setConfirmingId] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    setLoadError('');
    api.get('/admin/platform-fees', { params: { month, year }, signal: request.signal })
      .then(response => { if (!request.signal.aborted) setData(response.data); })
      .catch(err => { if (!request.signal.aborted) setLoadError(err.response?.data?.error || t.failed); });
    return () => request.abort();
  }, [month, year, reload, t.failed]);

  useEffect(() => {
    const refresh = () => setReload(version => version + 1);
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  const changePeriod = nextPeriod => {
    setNotice(null);
    setParams({ month: String(nextPeriod.month), year: String(nextPeriod.year) }, { replace: true });
  };

  const confirmCollection = async row => {
    const confirmation = {
      received_subscriber_count: Number(row.received_subscriber_count),
      pending_subscriber_count: Number(row.pending_subscriber_count),
      pending_amount_usd: Number(row.pending_amount_usd).toFixed(4),
    };
    const values = {
      owner: row.owner_name,
      amount: formatFee(confirmation.pending_amount_usd),
      count: confirmation.pending_subscriber_count,
    };
    const approved = await confirm({
      title: t.confirmFeeCollection,
      message: t.confirmFeeFrom.replace(/\{(owner|amount|count)\}/g, (_, key) => values[key]),
      confirmText: t.confirmCollection,
      cancelText: t.cancel,
      intent: 'warning',
    });
    if (!approved) return;
    setConfirmingId(row.id);
    setNotice(null);
    try {
      const { data: result } = await api.put(`/admin/platform-fees/${row.id}/confirm`, confirmation);
      setData(existing => {
        if (!existing) return existing;
        return {
          ...existing,
          rows: existing.rows.map(item => item.id === row.id ? { ...item, ...result.collection } : item),
        };
      });
      setReload(version => version + 1);
      setNotice({ type: 'success', text: t.feeMarkedReceived });
    } catch (err) {
      if (err.response?.status === 409) {
        setData(null);
        setReload(version => version + 1);
      }
      setNotice({ type: 'danger', text: err.response?.data?.error || t.failed });
    } finally {
      setConfirmingId(null);
    }
  };

  const ready = !loadError && data?.period?.month === month && data?.period?.year === year;
  const allRows = ready ? data.rows : [];
  const query = search.trim().toLocaleLowerCase();
  const rows = allRows.filter(row =>
    [row.owner_name, row.business_name, row.status, t[row.status]]
      .some(value => String(value ?? '').toLocaleLowerCase().includes(query))
  ).sort((left, right) => Number(right.status === 'pending') - Number(left.status === 'pending'));
  const emptyMessage = allRows.length ? t.noMatchingFeeCollections : <UiText>No collections for this period</UiText>;
  const badge = row => (
    <span className={row.status === 'received' ? 'badge-paid' : 'badge-unpaid'}>{t[row.status] || row.status}</span>
  );
  const confirmButton = row => (
    <button
      type="button"
      className="btn btn-sm btn-success"
      disabled={confirmingId !== null}
      onClick={() => confirmCollection(row)}
    >
      <FiCheck aria-hidden="true" /> {confirmingId === row.id ? t.loading : t.confirmCollection}
    </button>
  );

  return (
    <div>
      <div className="page-header">
        <span className="text-muted small">{months[month]} {year}</span>
        <AdminPeriodPicker period={{ month, year }} onChange={changePeriod} />
      </div>
      <div className="search-wrap admin-fee-search mb-3">
        <span className="search-icon"><FiSearch aria-hidden="true" /></span>
        <input
          type="search"
          className="form-control"
          aria-label={t.searchFeeCollections}
          placeholder={t.searchFeeCollections}
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
      </div>
      {notice && <div className={`alert alert-${notice.type}`} role="status"><UiText>{notice.text}</UiText></div>}
      {loadError && <div className="alert alert-danger" role="alert"><UiText>{loadError}</UiText></div>}
      {!ready && !loadError && <div className="spinner-border" role="status" aria-label={t.loading} />}
      {ready && (
        <div className="table-card">
          <div className="d-lg-none p-2">
            {rows.map(row => (
              <div className="data-card" key={row.id}>
                <div className="d-flex justify-content-between align-items-start gap-2">
                  <div className="admin-fee-owner">
                    <div className="data-card-title">{row.owner_name}</div>
                    {row.business_name && <div className="data-card-sub">{row.business_name}</div>}
                  </div>
                  {badge(row)}
                </div>
                <div className="data-card-row">
                  <span><UiText>Subscribers: </UiText><b>{Number(row.subscriber_count || 0)}</b></span>
                  <span>{t.platformFeeReceived} <b><bdi>{formatFee(row.received_amount_usd)}</bdi></b></span>
                </div>
                <div className="data-card-row">
                  <span>{t.platformFeePendingSubscribers} <b>{row.pending_subscriber_count}</b></span>
                  <span>{t.platformFeeDueNow} <b><bdi>{formatFee(row.pending_amount_usd)}</bdi></b></span>
                </div>
                {row.pending_subscriber_count > 0 && <div className="mt-2">{confirmButton(row)}</div>}
              </div>
            ))}
            {!rows.length && <div className="text-center text-muted p-3">{emptyMessage}</div>}
          </div>
          <div className="d-none d-lg-block table-responsive">
            <table className="table table-hover mb-0">
              <thead><tr>
                <th scope="col"><UiText>Owner</UiText></th>
                <th scope="col"><UiText>Subs</UiText></th>
                <th scope="col"><UiText>Fee/Sub</UiText></th>
                <th scope="col"><UiText>Expected</UiText></th>
                <th scope="col">{t.platformFeeReceived}</th>
                <th scope="col">{t.platformFeeDueNow}</th>
                <th scope="col">{t.status}</th>
                <th scope="col"><UiText>Received At</UiText></th>
                <th scope="col"><UiText>Confirmed By</UiText></th>
                <th scope="col">{t.actions}</th>
              </tr></thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.id}>
                    <td><b>{row.owner_name}</b>{row.business_name && <div className="text-muted small">{row.business_name}</div>}</td>
                    <td>{Number(row.subscriber_count || 0)}</td>
                    <td><bdi>{formatFee(row.fee_per_subscriber_usd)}</bdi></td>
                    <td><b><bdi>{formatFee(row.expected_amount_usd)}</bdi></b></td>
                    <td><bdi>{formatFee(row.received_amount_usd)}</bdi></td>
                    <td>
                      <b><bdi>{formatFee(row.pending_amount_usd)}</bdi></b>
                      {row.pending_subscriber_count > 0 && <div className="text-muted small">{t.platformFeePendingSubscribers} {row.pending_subscriber_count}</div>}
                    </td>
                    <td>{badge(row)}</td>
                    <td>{row.received_at ? formatDateTimeUtcPlus2(row.received_at) : '—'}</td>
                    <td>{row.confirmed_by_name || '—'}</td>
                    <td>{row.pending_subscriber_count > 0 ? confirmButton(row) : '—'}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={10} className="text-center text-muted p-4">{emptyMessage}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

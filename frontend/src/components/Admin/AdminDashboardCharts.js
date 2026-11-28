import React from 'react';
import { Link } from 'react-router-dom';
import { useLang } from '../../contexts/LangContext';

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4
});

function fill(value, total, color) {
  return {
    width: `${total > 0 ? Math.min(100, value / total * 100) : 0}%`,
    backgroundColor: color,
  };
}

export default function AdminDashboardCharts({ data, period }) {
  const { t } = useLang();
  const received = Number(data.collected_revenue || 0);
  const pending = Number(data.pending_revenue || 0);
  const expected = received + pending;
  const feeStatuses = [
    { label: t.received, value: received, color: 'var(--success)' },
    { label: t.pending, value: pending, color: 'var(--accent-bright)' },
  ];
  const totalBills = Number(data.total_bills || 0);
  const paid = Number(data.paid_bills || 0);
  const open = Number(data.open_bills || 0);
  const billStatuses = [
    { label: t.paid, value: paid, color: 'var(--success)' },
    { label: t.openBillStatuses, value: open, color: 'var(--accent-bright)' },
    { label: t.otherBillStatuses, value: Math.max(0, totalBills - paid - open), color: 'var(--info)' },
  ];

  return (
    <div className="admin-dashboard-charts">
      <section className="table-card admin-dashboard-chart" aria-labelledby="admin-fees-chart-title">
        <div className="admin-chart-heading">
          <h2 id="admin-fees-chart-title" className="card-title">{t.platformFees}</h2>
          <Link className="btn btn-sm btn-outline-primary" to={`/admin/platform-fees?month=${period.month}&year=${period.year}`}>
            {t.viewFeeCollections}
          </Link>
        </div>
        <div className="admin-chart-total">
          <strong><bdi>{usd.format(expected)}</bdi></strong>
          <span>{t.expectedFees}</span>
        </div>
        <div className="admin-chart-track admin-fee-track" aria-hidden="true">
          {feeStatuses.map(item => <span key={item.label} style={fill(item.value, expected, item.color)} />)}
        </div>
        <ul className="admin-chart-list">
          {feeStatuses.map(item => (
            <li key={item.label} className="admin-chart-label">
              <span><i className="admin-chart-swatch" style={{ backgroundColor: item.color }} aria-hidden="true" />{item.label}</span>
              <strong><bdi>{usd.format(item.value)}</bdi></strong>
            </li>
          ))}
        </ul>
      </section>
      <section className="table-card admin-dashboard-chart" aria-labelledby="admin-bills-chart-title">
        <h2 id="admin-bills-chart-title" className="card-title">{t.billsByStatus}</h2>
        <ul className="admin-chart-list admin-bill-chart">
          {billStatuses.map(item => (
            <li key={item.label}>
              <div className="admin-chart-label"><span>{item.label}</span><strong>{item.value.toLocaleString()}</strong></div>
              <div className="admin-chart-track" aria-hidden="true"><span style={fill(item.value, totalBills, item.color)} /></div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

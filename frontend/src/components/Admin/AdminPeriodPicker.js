import React, { useEffect, useState } from 'react';
import { useLang } from '../../contexts/LangContext';
import { MONTHS_AR, MONTHS_EN } from '../../i18n';
import AppSelect from '../Shared/AppSelect';

export default function AdminPeriodPicker({ period, onChange }) {
  const { lang, t } = useLang();
  const months = lang === 'ar' ? MONTHS_AR : MONTHS_EN;
  const [year, setYear] = useState(String(period.year));

  useEffect(() => setYear(String(period.year)), [period.year]);

  const changeYear = event => {
    const value = event.target.value;
    const nextYear = Number(value);
    setYear(value);
    if (Number.isInteger(nextYear) && nextYear >= 2020 && nextYear <= 2200 && nextYear !== period.year) {
      onChange({ ...period, year: nextYear });
    }
  };

  return (
    <div className="admin-period-picker">
      <AppSelect
        className="form-select form-select-sm"
        aria-label={t.month}
        mobileTitle={t.month}
        value={period.month}
        onChange={event => onChange({ ...period, month: Number(event.target.value) })}
      >
        {months.slice(1).map((month, index) => <option key={month} value={index + 1}>{month}</option>)}
      </AppSelect>
      <input
        type="number"
        className="form-control form-control-sm"
        aria-label={t.year}
        min={2020}
        max={2200}
        value={year}
        onChange={changeYear}
        onBlur={() => setYear(String(period.year))}
      />
    </div>
  );
}

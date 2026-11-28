import React, { useId, useState } from 'react';
import { useLang } from '../../contexts/LangContext';

const PHONE_PATTERN = '[+]961[0-9]{7,8}';
const validPhone = new RegExp(`^${PHONE_PATTERN}$`);

export default function PhoneField({ id, label, value, onChange, name = 'phone', required = false }) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const { t } = useLang();
  const [showError, setShowError] = useState(false);
  const invalid = showError && Boolean(value) && !validPhone.test(value);

  return <>
    <label htmlFor={inputId} className="form-label">{label || t.phone}</label>
    <input
      id={inputId}
      name={name}
      type="tel"
      autoComplete={name === 'phone' ? 'tel' : 'off'}
      dir="ltr"
      className={`form-control${invalid ? ' is-invalid' : ''}`}
      value={value}
      onChange={onChange}
      onBlur={event => setShowError(event.currentTarget.validity.patternMismatch)}
      onInvalid={() => setShowError(true)}
      required={required}
      pattern={PHONE_PATTERN}
      placeholder="+961XXXXXXXX"
      title={t.phoneFormat}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? `${inputId}-error` : undefined}
    />
    {invalid && <div id={`${inputId}-error`} className="invalid-feedback" role="alert">{t.phoneFormat}</div>}
  </>;
}

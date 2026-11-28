import React, { useEffect, useId, useRef, useState } from 'react';
import { useLang } from '../../contexts/LangContext';

const PHONE_PREFIX = '+961';
const DIGIT_PATTERN = '[0-9]{7,8}';
const validDigits = new RegExp(`^${DIGIT_PATTERN}$`);

function withoutPrefix(phone) {
  return phone.startsWith(PHONE_PREFIX) ? phone.slice(PHONE_PREFIX.length) : phone;
}

export default function PhoneField({ id, label, value, onValueChange, name = 'phone', required = false }) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const prefixId = `${inputId}-prefix`;
  const errorId = `${inputId}-error`;
  const inputRef = useRef(null);
  const { t } = useLang();
  const [showError, setShowError] = useState(false);
  const digits = withoutPrefix(value || '');
  const legacyFormat = Boolean(value && (!value.startsWith(PHONE_PREFIX) || !digits));
  const invalid = showError && (legacyFormat || (Boolean(digits) && !validDigits.test(digits)));

  useEffect(() => {
    inputRef.current.setCustomValidity(legacyFormat ? t.phoneFormat : '');
  }, [legacyFormat, t.phoneFormat]);

  return <>
    <label htmlFor={inputId} className="form-label">{label || t.phone}</label>
    <div className="input-group" dir="ltr">
      <span id={prefixId} className="input-group-text phone-prefix">{PHONE_PREFIX}</span>
      <input
        ref={inputRef}
        id={inputId}
        name={name}
        type="tel"
        inputMode="numeric"
        autoComplete={name === 'phone' ? 'tel-national' : 'off'}
        className={`form-control${invalid ? ' is-invalid' : ''}`}
        value={digits}
        onChange={event => {
          const nextDigits = withoutPrefix(event.target.value);
          onValueChange(nextDigits ? PHONE_PREFIX + nextDigits : '');
        }}
        onBlur={event => setShowError(!event.currentTarget.validity.valid)}
        onInvalid={() => setShowError(true)}
        required={required}
        pattern={DIGIT_PATTERN}
        title={t.phoneFormat}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${prefixId} ${errorId}` : prefixId}
      />
    </div>
    {invalid && <div id={errorId} className="invalid-feedback d-block" role="alert">{t.phoneFormat}</div>}
  </>;
}

import React, { useEffect, useRef, useState } from 'react';
import UiText from './UiText';

export function useDialogSubmission() {
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const submit = async (action, fallback) => {
    if (submitting.current) return;
    submitting.current = true;
    setNotice(null);
    setBusy(true);
    try {
      await action();
    } catch (error) {
      setNotice({ type: 'danger', text: error.response?.data?.error || fallback });
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return { notice, setNotice, busy, submit };
}

export default function DialogNotice({ notice }) {
  const alert = useRef(null);

  useEffect(() => {
    if (notice?.text) alert.current?.scrollIntoView?.({ block: 'nearest' });
  }, [notice]);

  if (!notice?.text) return null;
  return (
    <div ref={alert} className={`alert alert-${notice.type || 'danger'} mb-3`} role="alert">
      <UiText>{notice.text}</UiText>
    </div>
  );
}

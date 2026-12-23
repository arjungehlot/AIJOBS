'use client';
import { useEffect } from 'react';

/** Attractive confirmation modal — replaces browser window.confirm(). */
export function ConfirmModal({ icon, title, message, confirmLabel, confirmTone, onConfirm, onCancel }: {
  icon: string; title: string; message: string; confirmLabel: string; confirmTone: 'primary' | 'danger';
  onConfirm: () => void; onCancel: () => void;
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); if (e.key === 'Enter') onConfirm(); };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [onConfirm, onCancel]);
  return (
    <div className="ou-modal" role="dialog" aria-modal="true" aria-label={title} onClick={onCancel}
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
      <div className="ou-confirm-box" onClick={(e) => e.stopPropagation()}>
        <div className="ou-confirm-icon">{icon}</div>
        <h3 className="ou-confirm-title">{title}</h3>
        <p className="ou-confirm-msg">{message}</p>
        <div className="ou-confirm-btns">
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button type="button" className={`btn ${confirmTone === 'danger' ? 'ou-btn-danger' : 'primary'}`} onClick={onConfirm} autoFocus>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

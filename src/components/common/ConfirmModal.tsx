import React, { useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Dialog } from './Dialog';

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  isDanger?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen, title, message, confirmText = '确定', cancelText = '取消', isDanger = false, onConfirm, onCancel,
}) => {
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  if (!isOpen) return null;

  const confirm = async () => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      await onConfirm();
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const close = () => { if (!busy.current) onCancel(); };

  return (
    <Dialog title={title} onClose={close} className="confirm-dialog p-6">
      <div className="flex items-start gap-4">
        <AlertTriangle size={23} className={isDanger ? 'text-danger-ink shrink-0' : 'text-warning-ink shrink-0'} />
        <div>
          <h3>{title}</h3>
          <p className="muted mt-2">{message}</p>
        </div>
      </div>
      <div className="modal-actions mt-6">
        <button type="button" className="button" data-initial-focus disabled={pending} onClick={close}>{cancelText}</button>
        <button type="button" className={`button ${isDanger ? 'danger' : 'primary'}`}
          onClick={() => void confirm()} disabled={pending}>{pending ? '处理中…' : confirmText}</button>
      </div>
    </Dialog>
  );
};

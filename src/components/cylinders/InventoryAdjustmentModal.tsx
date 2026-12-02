import React, { useState, useEffect } from 'react';
import type { CylinderType } from '../../types/database.types';
import { getCylinderTypes, getTodayKolkataDate, recordInventoryAdjustment } from '../../lib/db';
import { useToast } from '../../context/ToastContext';
import { useModalEscape } from '../../hooks/useModalEscape';
import { ModalPortal } from '../common/ModalPortal';
import { X, SlidersHorizontal, Save, AlertCircle } from 'lucide-react';

interface InventoryAdjustmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const InventoryAdjustmentModal: React.FC<InventoryAdjustmentModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  useModalEscape(isOpen, onClose);
  const { showSuccess, showError } = useToast();

  const [cylinderTypes, setCylinderTypes] = useState<CylinderType[]>([]);
  const [cylinderTypeId, setCylinderTypeId] = useState('');
  const [stockBucket, setStockBucket] = useState<'full' | 'empty' | 'damaged'>('full');
  const [direction, setDirection] = useState<'add' | 'remove'>('add');
  const [quantity, setQuantity] = useState(1);
  const [adjustmentDate, setAdjustmentDate] = useState(getTodayKolkataDate());
  const [reason, setReason] = useState('');
  const [allowNegative, setAllowNegative] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setQuantity(1);
    setReason('');
    setAllowNegative(false);
    setAdjustmentDate(getTodayKolkataDate());
    getCylinderTypes()
      .then((types) => {
        setCylinderTypes(types);
        if (types.length > 0) setCylinderTypeId(types[0].id);
      })
      .catch((err) => setErrorMsg(err?.message || 'Failed to load cylinder types.'));
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg('');

    if (!cylinderTypeId) {
      setErrorMsg('Select a cylinder type.');
      return;
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      setErrorMsg('Quantity must be a positive whole number.');
      return;
    }
    if (!reason.trim()) {
      setErrorMsg('A written audit reason is required for inventory adjustments.');
      return;
    }

    setSubmitting(true);
    try {
      const delta = direction === 'add' ? quantity : -quantity;
      await recordInventoryAdjustment({
        cylinder_type_id: cylinderTypeId,
        stock_bucket: stockBucket,
        quantity_delta: delta,
        adjustment_date: adjustmentDate,
        reason: reason.trim(),
        allow_negative: allowNegative,
      });
      showSuccess('Inventory adjustment recorded in ledger and audit log.');
      onSuccess();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save adjustment.');
      showError(err?.message || 'Failed to save adjustment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto backdrop-enter">
        <div className="bg-white dark:bg-[#171717] rounded-2xl shadow-2xl border border-[#E5E5E5] dark:border-[#2A2A2A] w-full max-w-lg overflow-hidden modal-enter my-auto">
          <div className="px-6 py-4 flex items-center justify-between border-b border-[#F1F1F1] dark:border-[#262626]">
            <div>
              <h2 className="text-base sm:text-lg font-black text-[#171717] dark:text-white flex items-center gap-2">
                <SlidersHorizontal className="w-5 h-5 text-[#E31B23]" /> Approved Inventory Adjustment
              </h2>
              <p className="text-xs font-semibold text-[#525252] dark:text-[#D4D4D4] mt-0.5">
                Adjust Full, Empty, or Damaged/Unusable Cylinder Stock
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-[#737373] hover:text-[#171717] dark:hover:text-white p-1.5 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4 text-[#171717] dark:text-[#F5F5F5]">
            {errorMsg && (
              <div className="p-3 bg-[#FFF1F2] border border-[#FFD6D8] text-[#DC2626] text-xs rounded-xl flex items-center gap-2 font-bold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-extrabold text-[#525252] dark:text-[#D4D4D4] mb-1">
                  Cylinder Type <span className="text-[#DC2626]">*</span>
                </label>
                <select
                  required
                  value={cylinderTypeId}
                  onChange={(e) => setCylinderTypeId(e.target.value)}
                  className="w-full px-3.5 py-2.5 min-h-[44px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl text-xs font-bold"
                >
                  {cylinderTypes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-[#525252] dark:text-[#D4D4D4] mb-1">
                  Stock Category <span className="text-[#DC2626]">*</span>
                </label>
                <select
                  value={stockBucket}
                  onChange={(e) => setStockBucket(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 min-h-[44px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl text-xs font-bold"
                >
                  <option value="full">Full Cylinders</option>
                  <option value="empty">Empty Cylinders</option>
                  <option value="damaged">Damaged / Unusable</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-extrabold text-[#525252] dark:text-[#D4D4D4] mb-1">
                  Action
                </label>
                <select
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 min-h-[44px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl text-xs font-bold"
                >
                  <option value="add">Add (+)</option>
                  <option value="remove">Deduct (-)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-[#525252] dark:text-[#D4D4D4] mb-1">
                  Quantity <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-full px-3.5 py-2.5 min-h-[44px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl text-xs font-black"
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-[#525252] dark:text-[#D4D4D4] mb-1">
                  Adjustment Date
                </label>
                <input
                  type="date"
                  required
                  value={adjustmentDate}
                  onChange={(e) => setAdjustmentDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 min-h-[44px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl text-xs font-bold"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-extrabold text-[#525252] dark:text-[#D4D4D4] mb-1">
                Audit Reason <span className="text-[#DC2626]">*</span>
              </label>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Physical warehouse count reconciliation / valve repair"
                className="w-full px-3.5 py-2.5 min-h-[44px] bg-white dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl text-xs font-semibold"
              />
            </div>

            {direction === 'remove' && (
              <label className="flex items-center gap-2 text-xs font-bold text-[#525252] dark:text-[#D4D4D4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowNegative}
                  onChange={(e) => setAllowNegative(e.target.checked)}
                  className="w-4 h-4 accent-[#E31B23]"
                />
                <span>Allow negative balance override (logged in audit trail)</span>
              </label>
            )}

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#F1F1F1] dark:border-[#262626]">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-bold text-[#525252] border border-[#E5E5E5] dark:border-[#2A2A2A]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl text-xs font-black text-white bg-[#E31B23] hover:bg-[#C9151C] disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {submitting ? 'Saving...' : 'Save Adjustment'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </ModalPortal>
  );
};

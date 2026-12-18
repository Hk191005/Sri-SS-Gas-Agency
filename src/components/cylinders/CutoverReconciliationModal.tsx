import React, { useState, useEffect } from 'react';
import type { MonthlyInventoryItem } from '../../types/database.types';
import { getTodayKolkataDate, reconcileInventoryCutover } from '../../lib/db';
import { useToast } from '../../context/ToastContext';
import { useModalEscape } from '../../hooks/useModalEscape';
import { ModalPortal } from '../common/ModalPortal';
import { X, ClipboardCheck, Save, AlertCircle, ShieldAlert } from 'lucide-react';

interface CutoverReconciliationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  currentItems: MonthlyInventoryItem[];
}

interface CutoverRowState {
  cylinder_type_id: string;
  name: string;
  sysFull: number;
  sysEmpty: number;
  sysDamaged: number;
  physicalFull: string;
  physicalEmpty: string;
  physicalDamaged: string;
}

export const CutoverReconciliationModal: React.FC<CutoverReconciliationModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  currentItems,
}) => {
  useModalEscape(isOpen, onClose);
  const { showSuccess, showError } = useToast();

  const [cutoverDate, setCutoverDate] = useState(getTodayKolkataDate());
  const [reason, setReason] = useState('');
  const [rows, setRows] = useState<CutoverRowState[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setCutoverDate(getTodayKolkataDate());
    setReason('');
    setRows(
      currentItems.map((it) => ({
        cylinder_type_id: it.cylinder_type_id,
        name: it.name,
        sysFull: it.closing_full,
        sysEmpty: it.closing_empty,
        sysDamaged: it.closing_damaged,
        physicalFull: String(Math.max(0, it.closing_full)),
        physicalEmpty: String(Math.max(0, it.closing_empty)),
        physicalDamaged: String(Math.max(0, it.closing_damaged)),
      }))
    );
  }, [isOpen, currentItems]);

  if (!isOpen) return null;

  const updateRowField = (
    idx: number,
    field: 'physicalFull' | 'physicalEmpty' | 'physicalDamaged',
    val: string
  ) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, [field]: val } : r)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg('');

    if (!cutoverDate) {
      setErrorMsg('Cutover date is required.');
      return;
    }
    if (reason.trim().length < 5) {
      setErrorMsg('Please enter an audit reason (minimum 5 characters) explaining the verified physical stock count.');
      return;
    }
    if (rows.length === 0) {
      setErrorMsg('No active cylinder types available to reconcile.');
      return;
    }

    const payloadBalances = [];
    for (const r of rows) {
      const pf = Number.parseInt(r.physicalFull, 10);
      const pe = Number.parseInt(r.physicalEmpty, 10);
      const pd = Number.parseInt(r.physicalDamaged, 10);
      if (Number.isNaN(pf) || pf < 0 || Number.isNaN(pe) || pe < 0 || Number.isNaN(pd) || pd < 0) {
        setErrorMsg(`Invalid non-negative count entered for ${r.name}.`);
        return;
      }
      payloadBalances.push({
        cylinder_type_id: r.cylinder_type_id,
        physical_full: pf,
        physical_empty: pe,
        physical_damaged: pd,
      });
    }

    setSubmitting(true);
    try {
      const idempKey = `CUTOVER_UI_${cutoverDate}_${Date.now()}`;
      const res = await reconcileInventoryCutover({
        cutover_date: cutoverDate,
        reason: reason.trim(),
        idempotency_key: idempKey,
        balances: payloadBalances,
      });
      if ((res.deduplicated_count || (res as { deduplicated?: boolean }).deduplicated) && res.applied_count === 0) {
        const dupMsg = `Cutover already recorded for ${cutoverDate}. Use another cutover date or verify ledger entries.`;
        setErrorMsg(dupMsg);
        showError(dupMsg);
        return;
      }
      showSuccess(`Physical cutover stock reconciled (${res.applied_count} cylinder type(s)) without touching historical cost/P&L.`);
      onSuccess();
      onClose();
    } catch (err: any) {
      const msg = err?.message || 'Failed to record cutover reconciliation.';
      setErrorMsg(msg);
      showError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto backdrop-enter">
        <div className="bg-white dark:bg-[#171717] rounded-2xl shadow-2xl border border-[#E5E5E5] dark:border-[#2A2A2A] w-full max-w-2xl overflow-hidden modal-enter my-auto">
          <div className="px-6 py-4 flex items-center justify-between border-b border-[#F1F1F1] dark:border-[#262626]">
            <div>
              <h2 className="text-base sm:text-lg font-black text-[#171717] dark:text-white flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5 text-[#E31B23]" /> Physical Cutover Inventory Reconciliation
              </h2>
              <p className="text-xs font-semibold text-[#525252] dark:text-[#D4D4D4] mt-0.5">
                Record owner-verified physical warehouse stock as of a documented cutover date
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
            <div className="p-3 bg-[#F8FAFC] dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl text-[11px] font-semibold text-[#525252] dark:text-[#D4D4D4] flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
              <span>
                Preserves all historical sales, supplier purchases, and movements. Cutover deltas record{' '}
                <strong>no automatic financial loss</strong> (unit cost stays unassigned) and reject duplicate cutover submissions on the same date.
              </span>
            </div>

            {errorMsg && (
              <div className="p-3 bg-[#FFF1F2] border border-[#FFD6D8] text-[#DC2626] text-xs rounded-xl flex items-center gap-2 font-bold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1">
                  Documented Cutover Date
                </label>
                <input
                  type="date"
                  required
                  value={cutoverDate}
                  onChange={(e) => setCutoverDate(e.target.value)}
                  className="w-full px-3 py-2 min-h-[42px] bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1">
                  Audit Verification Reason
                </label>
                <input
                  type="text"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Owner physical godown count before V2 go-live"
                  className="w-full px-3 py-2 min-h-[42px] bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-bold"
                />
              </div>
            </div>

            <div className="border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAFAFA] dark:bg-[#1F1F1F] border-b border-[#E5E5E5] dark:border-[#2A2A2A] text-[10px] font-black uppercase text-[#737373]">
                    <th className="py-2.5 px-3">Cylinder</th>
                    <th className="py-2.5 px-2 text-right">Ledger F/E/D</th>
                    <th className="py-2.5 px-2 text-center">Verified Full</th>
                    <th className="py-2.5 px-2 text-center">Verified Empty</th>
                    <th className="py-2.5 px-2 text-center">Verified Damaged</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F1F1] dark:divide-[#262626]">
                  {rows.map((r, idx) => (
                    <tr key={r.cylinder_type_id}>
                      <td className="py-2.5 px-3 font-black">{r.name}</td>
                      <td className="py-2.5 px-2 text-right font-mono text-[11px] text-[#737373]">
                        {r.sysFull} / {r.sysEmpty} / {r.sysDamaged}
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min={0}
                          required
                          aria-label={`${r.name} verified full`}
                          value={r.physicalFull}
                          onChange={(e) => updateRowField(idx, 'physicalFull', e.target.value)}
                          className="w-20 mx-auto block px-2 py-1.5 text-center font-black bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-lg"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min={0}
                          required
                          aria-label={`${r.name} verified empty`}
                          value={r.physicalEmpty}
                          onChange={(e) => updateRowField(idx, 'physicalEmpty', e.target.value)}
                          className="w-20 mx-auto block px-2 py-1.5 text-center font-black bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-lg"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min={0}
                          required
                          aria-label={`${r.name} verified damaged`}
                          value={r.physicalDamaged}
                          onChange={(e) => updateRowField(idx, 'physicalDamaged', e.target.value)}
                          className="w-20 mx-auto block px-2 py-1.5 text-center font-black bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-lg"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 text-xs font-bold text-[#525252] dark:text-[#D4D4D4] hover:bg-slate-100 dark:hover:bg-[#262626] rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#E31B23] hover:bg-[#C9151C] text-white text-xs font-black rounded-xl disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{submitting ? 'Recording Cutover...' : 'Save Cutover Reconciliation'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </ModalPortal>
  );
};

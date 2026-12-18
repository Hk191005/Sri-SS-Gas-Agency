import React, { useState, useEffect, useMemo } from 'react';
import { getCylinderStockSummary, getInventoryOpeningBalances, updateInventoryOpeningBalances } from '../../lib/db';
import { useToast } from '../../context/ToastContext';
import { useModalEscape } from '../../hooks/useModalEscape';
import { ModalPortal } from '../common/ModalPortal';
import { X, Save, AlertCircle, Database, Info, Loader2, AlertTriangle } from 'lucide-react';

interface EditOpeningStockModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

interface StockRowState {
  cylinderTypeId: string;
  name: string;
  weightKg: number;
  currentOpeningFull: number;
  currentOpeningEmpty: number;
  currentOpeningDamaged: number;
  // Net transaction deltas derived as (closingBalance - currentOpening)
  fullNetDelta: number;
  emptyNetDelta: number;
  damagedNetDelta: number;
  inputFull: string;
  inputEmpty: string;
  inputDamaged: string;
}

function parseWholeInt(val: string): number | null {
  const trimmed = val.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < 0 || num > 2147483647) return null;
  return num;
}

export const EditOpeningStockModal: React.FC<EditOpeningStockModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  useModalEscape(isOpen, onClose);
  const { showSuccess, showError } = useToast();

  const [rows, setRows] = useState<StockRowState[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadData = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [summaries, balances] = await Promise.all([
        getCylinderStockSummary(),
        getInventoryOpeningBalances(),
      ]);

      const mappedRows: StockRowState[] = summaries.map((s) => {
        const balanceRec = balances.find((b) => b.cylinder_type_id === s.cylinder_type_id);
        const openingFull = balanceRec ? balanceRec.opening_full_quantity : (s.opening_balance ?? 0);
        const openingEmpty = balanceRec?.opening_empty_quantity ?? s.opening_empty ?? 0;
        const openingDamaged = balanceRec?.opening_damaged_quantity ?? s.opening_damaged ?? 0;

        return {
          cylinderTypeId: s.cylinder_type_id || '',
          name: s.size,
          weightKg: s.weight_kg ?? 0,
          currentOpeningFull: openingFull,
          currentOpeningEmpty: openingEmpty,
          currentOpeningDamaged: openingDamaged,
          fullNetDelta: s.available - openingFull,
          emptyNetDelta: s.empty - openingEmpty,
          damagedNetDelta: (s.damaged ?? 0) - openingDamaged,
          inputFull: String(openingFull),
          inputEmpty: String(openingEmpty),
          inputDamaged: String(openingDamaged),
        };
      });

      mappedRows.sort((a, b) => a.weightKg - b.weightKg);
      setRows(mappedRows);
    } catch (err: any) {
      console.error('Failed to load opening balances:', err);
      setErrorMsg(err.message || 'Failed to load current opening stock configuration from Supabase.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadData();
    }
  }, [isOpen]);

  const negativePreviewItems = useMemo(() => {
    return rows
      .map((r) => {
        const pf = parseWholeInt(r.inputFull);
        const pe = parseWholeInt(r.inputEmpty);
        const pd = parseWholeInt(r.inputDamaged);
        const projFull = (pf ?? r.currentOpeningFull) + r.fullNetDelta;
        const projEmpty = (pe ?? r.currentOpeningEmpty) + r.emptyNetDelta;
        const projDamaged = (pd ?? r.currentOpeningDamaged) + r.damagedNetDelta;
        return {
          name: r.name,
          projFull,
          projEmpty,
          projDamaged,
          hasNegative: projFull < 0 || projEmpty < 0 || projDamaged < 0,
        };
      })
      .filter((x) => x.hasNegative);
  }, [rows]);

  if (!isOpen) return null;

  const handleFieldChange = (
    cylinderTypeId: string,
    field: 'inputFull' | 'inputEmpty' | 'inputDamaged',
    val: string
  ) => {
    setRows((prev) =>
      prev.map((r) => (r.cylinderTypeId === cylinderTypeId ? { ...r, [field]: val } : r))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || loading) return;
    setErrorMsg('');

    const updates: Array<{
      cylinder_type_id: string;
      opening_full_quantity: number;
      opening_empty_quantity: number;
      opening_damaged_quantity: number;
    }> = [];

    for (const r of rows) {
      const fullNum = parseWholeInt(r.inputFull);
      const emptyNum = parseWholeInt(r.inputEmpty);
      const damagedNum = parseWholeInt(r.inputDamaged);

      if (fullNum === null) {
        setErrorMsg(`${r.name} opening full stock must be a valid non-negative whole number (0 or greater).`);
        return;
      }
      if (emptyNum === null) {
        setErrorMsg(`${r.name} opening empty stock must be a valid non-negative whole number (0 or greater).`);
        return;
      }
      if (damagedNum === null) {
        setErrorMsg(`${r.name} opening damaged stock must be a valid non-negative whole number (0 or greater).`);
        return;
      }

      updates.push({
        cylinder_type_id: r.cylinderTypeId,
        opening_full_quantity: fullNum,
        opening_empty_quantity: emptyNum,
        opening_damaged_quantity: damagedNum,
      });
    }

    setSaving(true);
    try {
      await updateInventoryOpeningBalances(updates);
      showSuccess('Opening stock updated successfully.');
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Failed to update opening stock balances:', err);
      const userMessage = err.message || 'Unable to update opening stock. Please try again.';
      setErrorMsg(userMessage);
      showError(userMessage);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto backdrop-enter">
        <div className="bg-white dark:bg-[#171717] rounded-2xl shadow-2xl border border-[#E5E5E5] dark:border-[#2A2A2A] w-full max-w-2xl overflow-hidden modal-enter my-auto">
          <div className="bg-white dark:bg-[#171717] text-[#171717] dark:text-white px-6 py-4 flex items-center justify-between border-b border-[#F1F1F1] dark:border-[#262626]">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#FFF1F2] dark:bg-red-950/40 text-[#E31B23] flex items-center justify-center shrink-0 border border-[#FECDD3]">
                <Database className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-black text-[#171717] dark:text-white">Edit Opening Stock</h2>
                <p className="text-[11px] font-semibold text-[#737373]">
                  Configure baseline full, empty, and damaged cylinders (0 or higher allowed)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="p-1.5 rounded-lg text-[#737373] hover:text-[#171717] dark:hover:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#262626] transition-colors disabled:opacity-50"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="px-6 pt-4 space-y-2.5">
            <div className="p-3 bg-[#EEF2FF] dark:bg-indigo-950/30 border border-indigo-200/60 dark:border-indigo-900/40 rounded-xl flex items-start gap-2.5 text-xs text-[#3730A3] dark:text-indigo-300">
              <Info className="w-4 h-4 text-[#4F46E5] shrink-0 mt-0.5" />
              <div>
                <span className="font-black block">Unrestricted Baseline Configuration</span>
                <p className="text-[11px] font-medium leading-relaxed">
                  Enter verified opening full, empty, and damaged quantities directly. All historical sales, supplier bills, and payments remain preserved untouched and changes are audit-logged.
                </p>
              </div>
            </div>

            {negativePreviewItems.length > 0 && (
              <div
                role="status"
                className="p-2.5 bg-[#FFFBEB] dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/50 rounded-xl flex items-start gap-2 text-xs text-[#92400E] dark:text-amber-300"
              >
                <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                <p className="text-[11px] font-semibold leading-relaxed">
                  <strong>Non-Blocking Negative Balance Notice:</strong> Calculated closing stock will be negative for{' '}
                  {negativePreviewItems
                    .map((n) => `${n.name} (Full: ${n.projFull}, Empty: ${n.projEmpty}, Dmg: ${n.projDamaged})`)
                    .join('; ')}{' '}
                  because recorded transactions exceed these opening balances. Saving is still permitted.
                </p>
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {errorMsg && (
              <div role="alert" className="p-3 bg-[#FFF1F2] border border-[#FECDD3] text-[#DC2626] rounded-xl text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {loading ? (
              <div className="py-8 text-center text-xs font-bold text-[#737373] flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#E31B23]" />
                Loading authoritative opening balances from Supabase...
              </div>
            ) : (
              <div className="space-y-3">
                {rows.map((row) => {
                  const pf = parseWholeInt(row.inputFull);
                  const pe = parseWholeInt(row.inputEmpty);
                  const pd = parseWholeInt(row.inputDamaged);
                  const projFull = (pf ?? row.currentOpeningFull) + row.fullNetDelta;
                  const projEmpty = (pe ?? row.currentOpeningEmpty) + row.emptyNetDelta;
                  const projDamaged = (pd ?? row.currentOpeningDamaged) + row.damagedNetDelta;

                  return (
                    <div
                      key={row.cylinderTypeId}
                      className="p-3.5 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E5E5] dark:border-[#2A2A2A] space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-black text-[#171717] dark:text-white">
                          {row.name}
                        </span>
                        <span
                          className={`text-[11px] font-bold ${
                            projFull < 0 || projEmpty < 0 || projDamaged < 0
                              ? 'text-[#D97706]'
                              : 'text-[#16A34A] dark:text-emerald-400'
                          }`}
                        >
                          Calculated Closing: {projFull} Full · {projEmpty} Empty · {projDamaged} Damaged
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label
                            htmlFor={`input-stock-${row.cylinderTypeId}`}
                            className="block text-[11px] font-bold text-[#737373] mb-1"
                          >
                            Opening Full
                          </label>
                          <input
                            id={`input-stock-${row.cylinderTypeId}`}
                            type="number"
                            min="0"
                            step="1"
                            required
                            value={row.inputFull}
                            onChange={(e) => handleFieldChange(row.cylinderTypeId, 'inputFull', e.target.value)}
                            disabled={saving}
                            placeholder="0"
                            className="w-full px-3 py-2 min-h-[42px] bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#171717] dark:text-white text-right focus:outline-none focus:border-[#E31B23]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`input-empty-${row.cylinderTypeId}`}
                            className="block text-[11px] font-bold text-[#737373] mb-1"
                          >
                            Opening Empty
                          </label>
                          <input
                            id={`input-empty-${row.cylinderTypeId}`}
                            type="number"
                            min="0"
                            step="1"
                            required
                            value={row.inputEmpty}
                            onChange={(e) => handleFieldChange(row.cylinderTypeId, 'inputEmpty', e.target.value)}
                            disabled={saving}
                            placeholder="0"
                            className="w-full px-3 py-2 min-h-[42px] bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#171717] dark:text-white text-right focus:outline-none focus:border-[#E31B23]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`input-damaged-${row.cylinderTypeId}`}
                            className="block text-[11px] font-bold text-[#737373] mb-1"
                          >
                            Opening Damaged
                          </label>
                          <input
                            id={`input-damaged-${row.cylinderTypeId}`}
                            type="number"
                            min="0"
                            step="1"
                            required
                            value={row.inputDamaged}
                            onChange={(e) => handleFieldChange(row.cylinderTypeId, 'inputDamaged', e.target.value)}
                            disabled={saving}
                            placeholder="0"
                            className="w-full px-3 py-2 min-h-[42px] bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#171717] dark:text-white text-right focus:outline-none focus:border-[#E31B23]"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#F1F1F1] dark:border-[#262626]">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-bold text-[#525252] dark:text-[#D4D4D4] hover:bg-[#F5F5F5] dark:hover:bg-[#262626] transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || loading}
                className="flex items-center justify-center gap-2 bg-[#E31B23] hover:bg-[#C9151C] text-white font-black text-xs px-5 py-2.5 min-h-[44px] rounded-xl shadow-[0_4px_12px_rgba(227,27,35,0.2)] transition-all disabled:opacity-50 active:scale-98"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving Changes...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>Save Changes</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </ModalPortal>
  );
};

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  FileDown,
  Shield,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  X,
  Loader2,
  Users,
  Search,
  Download,
  Lock,
  CheckSquare,
  Square,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  FileWarning,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useModalEscape } from '../../hooks/useModalEscape';
import { ModalPortal } from '../common/ModalPortal';
import { AGENCY_BRANDING } from '../../lib/constants';
import {
  fetchActiveCustomersAndProofsSummary,
  verifySelectedCustomersProofAccessibility,
  generateBulkCustomerProofPdf,
  DOCUMENT_TYPE_LABELS,
  type CustomerProofExportSummary,
  type CustomerWithProofDocs,
  type ExportProgressUpdate,
  type GeneratedPdfResult,
  type ProofAccessibilityCheckResult,
} from '../../lib/customerProofsPdfExport';

interface ExportCustomerProofPdfModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSelectedIds?: string[];
}

const MODAL_PAGE_SIZE = 12;

export const ExportCustomerProofPdfModal: React.FC<ExportCustomerProofPdfModalProps> = ({
  isOpen,
  onClose,
  initialSelectedIds,
}) => {
  const [step, setStep] = useState<'select' | 'confirm' | 'generating' | 'done'>('select');
  const [isGenerating, setIsGenerating] = useState(false);
  useModalEscape(isOpen && !isGenerating, onClose);

  const { user } = useAuth();
  const { showSuccess, showError } = useToast();

  const [loadingSummary, setLoadingSummary] = useState(false);
  const [summary, setSummary] = useState<CustomerProofExportSummary | null>(null);
  const [loadError, setLoadError] = useState('');

  // Selection across pagination & filters
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilterTab, setActiveFilterTab] = useState<
    'all' | 'with_docs' | 'missing_docs' | 'individual' | 'company'
  >('all');
  const [currentPage, setCurrentPage] = useState(1);

  // Confirmation verification state
  const [verifyingProofs, setVerifyingProofs] = useState(false);
  const [verificationResult, setVerificationResult] = useState<ProofAccessibilityCheckResult | null>(null);

  // Generation state
  const [progress, setProgress] = useState<ExportProgressUpdate | null>(null);
  const [result, setResult] = useState<GeneratedPdfResult | null>(null);
  const [generationError, setGenerationError] = useState('');
  const abortControllerRef = useRef<AbortController | null>(null);

  // Verify Administrator / Owner authorization
  const isAuthorized = useMemo(() => {
    if (!user) return false;
    const emailLower = (user.email || '').toLowerCase();
    const roleLower = (user.role || '').toLowerCase();
    return (
      AGENCY_BRANDING.ADMIN_EMAILS.some((adm) => adm.toLowerCase() === emailLower) ||
      roleLower.includes('owner') ||
      roleLower.includes('admin')
    );
  }, [user]);

  useEffect(() => {
    if (!isOpen) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setSummary(null);
      setProgress(null);
      setResult(null);
      setLoadError('');
      setGenerationError('');
      setIsGenerating(false);
      setSearchQuery('');
      setActiveFilterTab('all');
      setCurrentPage(1);
      setStep('select');
      setSelectedIds(new Set());
      setVerificationResult(null);
      setVerifyingProofs(false);
      return;
    }

    if (!isAuthorized) {
      setLoadError(
        'Unauthorized: Active customer proof export is strictly restricted to Agency Owners and Authorized Administrators.'
      );
      return;
    }

    const loadSummaryData = async () => {
      setLoadingSummary(true);
      setLoadError('');
      try {
        const data = await fetchActiveCustomersAndProofsSummary();
        setSummary(data);
        if (initialSelectedIds && initialSelectedIds.length > 0) {
          const validIds = new Set(data.customers.map((c) => c.customer.id));
          setSelectedIds(new Set(initialSelectedIds.filter((id) => validIds.has(id))));
        } else {
          setSelectedIds(new Set());
        }
      } catch (err: any) {
        console.error('Failed to load active customers proof summary:', err);
        setLoadError(err.message || 'Failed to inspect customer records and storage vault.');
      } finally {
        setLoadingSummary(false);
      }
    };

    loadSummaryData();
  }, [isOpen, isAuthorized, initialSelectedIds]);

  // Filter customers list
  const filteredCustomers = useMemo(() => {
    if (!summary) return [];
    let list = [...summary.customers];

    if (activeFilterTab === 'with_docs') {
      list = list.filter((c) => c.hasProof);
    } else if (activeFilterTab === 'missing_docs') {
      list = list.filter((c) => !c.hasProof);
    } else if (activeFilterTab === 'individual') {
      list = list.filter((c) => c.customer.customer_type === 'individual');
    } else if (activeFilterTab === 'company') {
      list = list.filter((c) => c.customer.customer_type === 'company');
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (c) =>
          c.customer.name?.toLowerCase().includes(q) ||
          c.customer.customer_code?.toLowerCase().includes(q) ||
          c.customer.phone?.toLowerCase().includes(q) ||
          c.customer.company_name?.toLowerCase().includes(q) ||
          c.customer.street?.toLowerCase().includes(q) ||
          c.customer.area1?.toLowerCase().includes(q) ||
          c.customer.city?.toLowerCase().includes(q)
      );
    }

    return list;
  }, [summary, activeFilterTab, searchQuery]);

  // Reset to page 1 when search/filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, activeFilterTab]);

  const totalPages = Math.max(1, Math.ceil(filteredCustomers.length / MODAL_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedCustomers = useMemo(() => {
    const start = (safePage - 1) * MODAL_PAGE_SIZE;
    return filteredCustomers.slice(start, start + MODAL_PAGE_SIZE);
  }, [filteredCustomers, safePage]);

  const selectedCustomerRecords: CustomerWithProofDocs[] = useMemo(() => {
    if (!summary) return [];
    return summary.customers.filter((c) => selectedIds.has(c.customer.id));
  }, [summary, selectedIds]);

  // Selection helpers clearly distinguishing current page vs all filtered results
  const allCurrentPageSelected =
    paginatedCustomers.length > 0 &&
    paginatedCustomers.every((c) => selectedIds.has(c.customer.id));
  const someCurrentPageSelected = paginatedCustomers.some((c) => selectedIds.has(c.customer.id));

  const allFilteredSelected =
    filteredCustomers.length > 0 &&
    filteredCustomers.every((c) => selectedIds.has(c.customer.id));

  const toggleCustomer = (customerId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(customerId)) {
        next.delete(customerId);
      } else {
        next.add(customerId);
      }
      return next;
    });
  };

  const handleToggleCurrentPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allCurrentPageSelected) {
        paginatedCustomers.forEach((c) => next.delete(c.customer.id));
      } else {
        paginatedCustomers.forEach((c) => next.add(c.customer.id));
      }
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredCustomers.forEach((c) => next.add(c.customer.id));
      return next;
    });
  };

  const handleDeselectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredCustomers.forEach((c) => next.delete(c.customer.id));
      return next;
    });
  };

  const handleClearAllSelection = () => {
    setSelectedIds(new Set());
  };

  const handleProceedToConfirmation = async () => {
    if (!summary || selectedCustomerRecords.length === 0 || !isAuthorized) return;
    setStep('confirm');
    setVerifyingProofs(true);
    setVerificationResult(null);
    setGenerationError('');
    try {
      const check = await verifySelectedCustomersProofAccessibility(selectedCustomerRecords);
      setVerificationResult(check);
    } catch (err: any) {
      setGenerationError(err.message || 'Failed to verify proof document accessibility.');
    } finally {
      setVerifyingProofs(false);
    }
  };

  const handleStartExport = async () => {
    if (!summary || isGenerating || !isAuthorized || selectedCustomerRecords.length === 0) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setStep('generating');
    setIsGenerating(true);
    setGenerationError('');
    setProgress({
      phase: 'fetching_records',
      percent: 2,
      message: `Validating ${selectedCustomerRecords.length} selected active customer(s) on server...`,
    });

    try {
      const selectedIdArray = selectedCustomerRecords.map((c) => c.customer.id);
      const serverValidatedSummary = await fetchActiveCustomersAndProofsSummary(selectedIdArray);

      const exportResult = await generateBulkCustomerProofPdf(
        serverValidatedSummary,
        (p) => {
          setProgress(p);
        },
        {
          signal: controller.signal,
          mode:
            serverValidatedSummary.totalActiveCustomers === summary.totalActiveCustomers
              ? 'all_active'
              : 'selective',
        }
      );

      setResult(exportResult);
      setStep('done');
      showSuccess(
        `PDF Dossier generated for ${exportResult.totalActiveCustomers} selected customer(s) (${exportResult.totalPages} pages).`
      );
    } catch (err: any) {
      if (err?.message === 'EXPORT_CANCELLED') {
        setStep('confirm');
        showError('PDF generation was cancelled.');
      } else {
        console.error('Selective customer proof PDF generation failed:', err);
        setGenerationError(err.message || 'PDF generation encountered an error.');
        showError(err.message || 'Failed to generate customer proof PDF.');
        setStep('confirm');
      }
    } finally {
      setIsGenerating(false);
      abortControllerRef.current = null;
    }
  };

  const handleCancelOngoingExport = () => {
    abortControllerRef.current?.abort();
  };

  const handleDownloadAgain = () => {
    if (!result?.blob || typeof window === 'undefined') return;
    const blob =
      result.blob instanceof Blob
        ? result.blob
        : new Blob([result.blob], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!isOpen) return null;

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="export-proof-modal-title"
          className="bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-2xl shadow-2xl w-full max-w-3xl max-h-[94vh] flex flex-col overflow-hidden my-auto modal-enter"
        >
          {/* Header */}
          <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[#F1F5F9] dark:border-[#262626] flex items-center justify-between bg-[#FAFAFA] dark:bg-[#1E1E1E] shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#FFF1F2] dark:bg-red-950/40 text-[#E31B23] flex items-center justify-center shrink-0 border border-red-200/50 dark:border-red-900/40 shadow-xs">
                <FileDown className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3
                  id="export-proof-modal-title"
                  className="text-sm sm:text-base font-black text-[#111111] dark:text-white flex flex-wrap items-center gap-1.5"
                >
                  <span>Export Active Customers PDF</span>
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-[#FFF1F2] dark:bg-red-950/50 text-[#E31B23] border border-red-200/50 dark:border-red-900/50">
                    {step === 'select'
                      ? 'Step 1 · Select'
                      : step === 'confirm'
                      ? 'Step 2 · Confirm'
                      : step === 'generating'
                      ? 'Generating'
                      : 'Complete'}
                  </span>
                </h3>
                <p className="text-[11px] font-semibold text-[#525252] dark:text-[#A3A3A3] mt-0.5 truncate">
                  Two A4 pages per selected active customer (Details + Private Proof Document)
                </p>
              </div>
            </div>

            {!isGenerating && (
              <button
                type="button"
                onClick={onClose}
                className="p-2 text-[#737373] hover:text-[#171717] dark:hover:text-white rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#262626] transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center cursor-pointer"
                title="Close modal"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Modal Body */}
          <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1 min-h-0">
            {/* Unauthorized State */}
            {!isAuthorized && (
              <div className="p-4 bg-[#FFF1F2] dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-xl flex items-start gap-3 text-xs text-[#DC2626] font-bold">
                <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-black text-sm">Access Restricted</h4>
                  <p className="mt-1 leading-relaxed text-[#B91C1C] dark:text-red-300">
                    {loadError ||
                      'Only authorized agency owner/administrator accounts can perform customer proof PDF exports.'}
                  </p>
                </div>
              </div>
            )}

            {/* Load Error */}
            {loadError && isAuthorized && (
              <div className="p-4 bg-[#FFF1F2] border border-[#FFD6D8] rounded-xl flex items-start gap-3 text-xs text-[#DC2626] font-bold">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-black text-sm">Inspection Error</h4>
                  <p className="mt-1 font-semibold">{loadError}</p>
                </div>
              </div>
            )}

            {/* Loading Summary */}
            {loadingSummary && (
              <div className="py-12 text-center space-y-3">
                <Loader2 className="w-8 h-8 animate-spin text-[#E31B23] mx-auto" />
                <p className="text-xs font-bold text-[#171717] dark:text-white">
                  Loading eligible active customer records & proof metadata...
                </p>
                <p className="text-[11px] text-[#737373]">
                  Inactive and archived accounts are automatically excluded
                </p>
              </div>
            )}

            {/* STEP 1: SELECTIVE CUSTOMER PICKER */}
            {!loadingSummary && isAuthorized && summary && step === 'select' && (
              <div className="space-y-4">
                {/* Summary KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E5E5] dark:border-[#2E2E2E]">
                    <p className="text-[10px] font-extrabold uppercase text-[#737373]">Eligible Active</p>
                    <p className="text-lg font-black text-[#171717] dark:text-white mt-0.5">
                      {summary.totalActiveCustomers}
                    </p>
                  </div>
                  <div className="p-3 bg-[#FFF1F2] dark:bg-red-950/20 rounded-xl border border-[#FECDD3] dark:border-red-900/40">
                    <p className="text-[10px] font-extrabold uppercase text-[#E31B23]">Selected</p>
                    <p className="text-lg font-black text-[#E31B23] mt-0.5" data-testid="selected-customer-count">
                      {selectedIds.size}
                    </p>
                  </div>
                  <div className="p-3 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E5E5] dark:border-[#2E2E2E]">
                    <p className="text-[10px] font-extrabold uppercase text-[#16A34A]">With Proofs</p>
                    <p className="text-lg font-black text-[#16A34A] mt-0.5">
                      {summary.customersWithDocsCount}
                    </p>
                  </div>
                  <div className="p-3 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E5E5] dark:border-[#2E2E2E]">
                    <p className="text-[10px] font-extrabold uppercase text-[#D97706]">Missing Proofs</p>
                    <p className="text-lg font-black text-[#D97706] mt-0.5">
                      {summary.customersWithoutDocsCount}
                    </p>
                  </div>
                </div>

                {/* Filter Tabs & Search */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                    {[
                      { id: 'all', label: `All Active (${summary.totalActiveCustomers})` },
                      { id: 'with_docs', label: `With Proofs (${summary.customersWithDocsCount})` },
                      { id: 'missing_docs', label: `Missing (${summary.customersWithoutDocsCount})` },
                      { id: 'individual', label: 'Individuals' },
                      { id: 'company', label: 'Companies' },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveFilterTab(tab.id as any)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-black whitespace-nowrap transition-all cursor-pointer min-h-[34px] ${
                          activeFilterTab === tab.id
                            ? 'bg-[#E31B23] text-white'
                            : 'bg-[#F1F5F9] dark:bg-[#262626] text-[#525252] dark:text-[#D4D4D4] hover:bg-[#E2E8F0]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full sm:w-64 shrink-0">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#737373]" />
                    <input
                      type="text"
                      placeholder="Search name, SSG ID, phone, area..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-8 pr-3 py-1.5 min-h-[36px] bg-white dark:bg-[#1A1A1A] border border-[#E5E7EB] dark:border-[#2E2E2E] rounded-lg text-xs font-bold text-[#171717] dark:text-white placeholder-[#737373] focus:outline-none focus:border-[#E31B23]"
                    />
                  </div>
                </div>

                {/* Selection Scope Action Bar: Distinguishes Current Page vs All Filtered Results */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 bg-[#FAFAFA] dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2E2E2E] rounded-xl text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleToggleCurrentPage}
                      disabled={paginatedCustomers.length === 0}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#262626] border border-[#E5E5E5] dark:border-[#333] font-bold text-[#171717] dark:text-white hover:border-[#E31B23] transition-colors cursor-pointer disabled:opacity-40"
                    >
                      {allCurrentPageSelected ? (
                        <CheckSquare className="w-3.5 h-3.5 text-[#E31B23]" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-[#737373]" />
                      )}
                      <span>
                        {allCurrentPageSelected
                          ? `Deselect Page (${paginatedCustomers.length})`
                          : someCurrentPageSelected
                          ? `Select Rest of Page (${paginatedCustomers.length})`
                          : `Select Page (${paginatedCustomers.length})`}
                      </span>
                    </button>

                    {!allFilteredSelected ? (
                      <button
                        type="button"
                        onClick={handleSelectAllFiltered}
                        disabled={filteredCustomers.length === 0}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#FFF1F2] dark:bg-red-950/30 border border-[#FECDD3] dark:border-red-900/40 font-bold text-[#E31B23] hover:bg-[#FFE4E6] transition-colors cursor-pointer disabled:opacity-40"
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>Select All Filtered ({filteredCustomers.length})</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleDeselectAllFiltered}
                        disabled={filteredCustomers.length === 0}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#262626] border border-[#E5E5E5] dark:border-[#333] font-bold text-[#525252] dark:text-[#D4D4D4] hover:border-[#E31B23] transition-colors cursor-pointer disabled:opacity-40"
                      >
                        <span>Deselect All Filtered ({filteredCustomers.length})</span>
                      </button>
                    )}

                    {selectedIds.size > 0 && (
                      <button
                        type="button"
                        onClick={handleClearAllSelection}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-[#737373] hover:text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors cursor-pointer"
                      >
                        Clear All ({selectedIds.size})
                      </button>
                    )}
                  </div>

                  <span className="text-[11px] font-extrabold text-[#525252] dark:text-[#A3A3A3]">
                    Page {safePage} of {totalPages} · {filteredCustomers.length} matching
                  </span>
                </div>

                {/* Paginated Customer Checkbox List */}
                <div className="border border-[#E5E5E5] dark:border-[#2E2E2E] rounded-xl divide-y divide-[#F1F1F1] dark:divide-[#262626] max-h-64 overflow-y-auto">
                  {paginatedCustomers.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#737373] font-semibold">
                      No active customers matched your current search or filter.
                    </div>
                  ) : (
                    paginatedCustomers.map((c) => {
                      const isChecked = selectedIds.has(c.customer.id);
                      return (
                        <label
                          key={c.customer.id}
                          className={`px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs cursor-pointer transition-colors ${
                            isChecked
                              ? 'bg-[#FFF1F2]/60 dark:bg-red-950/20'
                              : 'hover:bg-[#FAFAFA] dark:hover:bg-[#1F1F1F]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleCustomer(c.customer.id)}
                              aria-label={`Select ${c.customer.name} (${c.customer.customer_code})`}
                              className="w-4 h-4 rounded border-[#D4D4D4] text-[#E31B23] focus:ring-[#E31B23] accent-[#E31B23] shrink-0 cursor-pointer"
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-black text-[#171717] dark:text-white truncate max-w-[200px] sm:max-w-xs">
                                  {c.customer.name}
                                </span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#F1F5F9] dark:bg-[#2A2A2A] text-[#525252] dark:text-[#A3A3A3] font-bold">
                                  {c.customer.customer_code}
                                </span>
                                {c.customer.company_name && (
                                  <span className="text-[10px] text-[#737373] font-semibold truncate max-w-[140px]">
                                    · {c.customer.company_name}
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-[#737373] mt-0.5 truncate">
                                +91 {c.customer.phone} · {c.customer.area1 || c.customer.city || 'Tiruppur'}
                              </p>
                            </div>
                          </div>

                          <div className="shrink-0">
                            {c.hasProof ? (
                              <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-black uppercase tracking-wider bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#16A34A] border border-emerald-200/60 dark:border-emerald-900/50">
                                <CheckCircle2 className="w-3 h-3" />
                                {c.documents.length} Doc{c.documents.length > 1 ? 's' : ''} (
                                {c.documents
                                  .map((d) => DOCUMENT_TYPE_LABELS[d.document_type] || d.document_type)
                                  .slice(0, 2)
                                  .join(', ')}
                                )
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-black uppercase tracking-wider bg-[#FFFBEB] dark:bg-amber-950/30 text-[#D97706] border border-amber-200/60 dark:border-amber-900/50">
                                <AlertTriangle className="w-3 h-3" />
                                Missing Proof
                              </span>
                            )}
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>

                {/* Pagination Controls */}
                {totalPages > 1 && (
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      disabled={safePage <= 1}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E5E5E5] dark:border-[#2E2E2E] text-xs font-bold text-[#171717] dark:text-white disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" /> Prev
                    </button>
                    <span className="text-[11px] font-bold text-[#737373]">
                      Showing {(safePage - 1) * MODAL_PAGE_SIZE + 1}–
                      {Math.min(safePage * MODAL_PAGE_SIZE, filteredCustomers.length)} of{' '}
                      {filteredCustomers.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      disabled={safePage >= totalPages}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E5E5E5] dark:border-[#2E2E2E] text-xs font-bold text-[#171717] dark:text-white disabled:opacity-40 cursor-pointer"
                    >
                      Next <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* STEP 2: EXPORT CONFIRMATION */}
            {step === 'confirm' && isAuthorized && (
              <div className="space-y-4">
                {verifyingProofs ? (
                  <div className="py-10 text-center space-y-3">
                    <Loader2 className="w-8 h-8 animate-spin text-[#E31B23] mx-auto" />
                    <p className="text-xs font-bold text-[#171717] dark:text-white">
                      Verifying private storage accessibility for {selectedCustomerRecords.length} selected customer(s)...
                    </p>
                    <p className="text-[11px] text-[#737373]">
                      Checking short-lived signed URLs for all attached proof documents
                    </p>
                  </div>
                ) : (
                  <>
                    {generationError && (
                      <div className="p-4 bg-[#FFF1F2] border border-[#FFD6D8] rounded-xl flex items-start gap-3 text-xs text-[#DC2626] font-bold">
                        <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                        <div>
                          <h4 className="font-black text-sm">Export Verification Notice</h4>
                          <p className="mt-1 font-semibold">{generationError}</p>
                        </div>
                      </div>
                    )}

                    {verificationResult && (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div className="p-3.5 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E5E5] dark:border-[#2E2E2E]">
                            <p className="text-[10px] font-extrabold uppercase text-[#737373]">
                              Selected Customers
                            </p>
                            <p className="text-2xl font-black text-[#171717] dark:text-white mt-1">
                              {verificationResult.selectedCustomerCount}
                            </p>
                            <p className="text-[10px] text-[#737373] mt-0.5">
                              {verificationResult.selectedCustomerCount * 2} A4 pages
                            </p>
                          </div>

                          <div className="p-3.5 bg-[#F0FDF4] dark:bg-emerald-950/20 rounded-xl border border-emerald-200 dark:border-emerald-900/40">
                            <p className="text-[10px] font-extrabold uppercase text-[#16A34A]">
                              Available Proofs
                            </p>
                            <p className="text-2xl font-black text-[#16A34A] mt-1">
                              {verificationResult.availableDocsCount}
                            </p>
                            <p className="text-[10px] text-[#15803D] mt-0.5">
                              Across {verificationResult.customersWithAvailableProofs} customer(s)
                            </p>
                          </div>

                          <div className="p-3.5 bg-[#FFFBEB] dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-900/40">
                            <p className="text-[10px] font-extrabold uppercase text-[#D97706]">
                              Missing Proofs
                            </p>
                            <p className="text-2xl font-black text-[#D97706] mt-1">
                              {verificationResult.customersWithMissingProofs}
                            </p>
                            <p className="text-[10px] text-[#B45309] mt-0.5">
                              Customers without image proof
                            </p>
                          </div>

                          <div className="p-3.5 bg-[#FFF1F2] dark:bg-red-950/20 rounded-xl border border-red-200 dark:border-red-900/40">
                            <p className="text-[10px] font-extrabold uppercase text-[#DC2626]">
                              Inaccessible Docs
                            </p>
                            <p className="text-2xl font-black text-[#DC2626] mt-1">
                              {verificationResult.inaccessibleDocsCount}
                            </p>
                            <p className="text-[10px] text-[#B91C1C] mt-0.5">
                              Unreachable or PDF format
                            </p>
                          </div>
                        </div>

                        {verificationResult.inaccessibleDocuments.length > 0 && (
                          <div className="p-4 bg-[#FFF1F2] dark:bg-red-950/20 border border-red-200 dark:border-red-900/40 rounded-xl space-y-2">
                            <h5 className="text-xs font-black text-[#DC2626] flex items-center gap-1.5">
                              <FileWarning className="w-4 h-4" />
                              <span>Inaccessible Proof Documents Detected</span>
                            </h5>
                            <div className="max-h-28 overflow-y-auto space-y-1 text-[11px] text-[#991B1B] dark:text-red-300">
                              {verificationResult.inaccessibleDocuments.map((item, idx) => (
                                <div key={idx} className="flex items-center justify-between gap-2">
                                  <span className="font-bold">
                                    {item.customerCode} · {item.customerName}
                                  </span>
                                  <span className="truncate">{item.reason}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="p-3.5 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E5E5] dark:border-[#2E2E2E] flex items-start gap-3">
                          <Shield className="w-5 h-5 text-[#E31B23] shrink-0 mt-0.5" />
                          <div className="text-xs space-y-1">
                            <h5 className="font-black text-[#171717] dark:text-white">
                              Export Confirmation & Privacy Safeguards
                            </h5>
                            <ul className="text-[11px] text-[#525252] dark:text-[#A3A3A3] space-y-0.5 list-disc list-inside font-semibold">
                              <li>
                                Only the {verificationResult.selectedCustomerCount} selected active customer(s) will be exported (duplicate IDs prevented).
                              </li>
                              <li>
                                Proof documents are fetched via short-lived (120s) authenticated signed URLs from private storage.
                              </li>
                              <li>
                                Export action is recorded in the immutable security audit log without storing document contents.
                              </li>
                            </ul>
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            )}

            {/* STEP 3: GENERATING PROGRESS */}
            {step === 'generating' && progress && (
              <div className="p-6 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-2xl border border-[#E5E5E5] dark:border-[#2E2E2E] space-y-4">
                <div className="flex items-center justify-between text-xs font-black">
                  <span className="text-[#171717] dark:text-white flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#E31B23]" />
                    <span>Generating Selective Customer PDF Dossier...</span>
                  </span>
                  <span className="text-[#E31B23] font-black text-sm">{progress.percent}%</span>
                </div>

                <div className="w-full bg-[#E5E5E5] dark:bg-[#333] h-2.5 rounded-full overflow-hidden">
                  <div
                    className="bg-gradient-to-r from-[#E31B23] to-[#C9151C] h-full transition-all duration-300 rounded-full"
                    style={{ width: `${Math.max(4, progress.percent)}%` }}
                  />
                </div>

                <div className="space-y-1 text-xs">
                  <p className="font-bold text-[#171717] dark:text-white">{progress.message}</p>
                  {progress.currentCustomerName && (
                    <p className="text-[11px] font-semibold text-[#737373]">
                      Current customer: {progress.currentCustomerName} ({progress.currentCustomerIndex} of{' '}
                      {progress.totalCustomers})
                    </p>
                  )}
                </div>

                <div className="pt-2 border-t border-[#E5E5E5] dark:border-[#2E2E2E] flex items-center justify-between gap-2 text-[11px] text-[#525252] dark:text-[#A3A3A3] font-medium">
                  <div className="flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                    <span>Original aspect ratio preserved · Private vault session active</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelOngoingExport}
                    className="px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/50 text-[#DC2626] font-bold hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    Cancel Export
                  </button>
                </div>
              </div>
            )}

            {/* STEP 4: COMPLETED RESULT */}
            {step === 'done' && result && (
              <div className="space-y-5">
                <div className="p-5 bg-[#F0FDF4] dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 rounded-2xl flex items-start gap-3.5 text-xs text-[#16A34A]">
                  <CheckCircle2 className="w-6 h-6 shrink-0 mt-0.5 text-[#16A34A]" />
                  <div className="space-y-1">
                    <h4 className="font-black text-sm text-[#15803D] dark:text-emerald-400">
                      Selective PDF Export Generated Successfully!
                    </h4>
                    <p className="font-semibold text-[#166534] dark:text-emerald-300 leading-relaxed">
                      Downloaded file: <span className="font-mono font-bold text-xs">{result.fileName}</span>
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3.5 bg-[#FAFAFA] dark:bg-[#1E1E1E] rounded-xl border border-[#E5E5E5] dark:border-[#2E2E2E] text-center">
                    <p className="text-[10px] font-extrabold uppercase text-[#737373]">Total A4 Pages</p>
                    <p className="text-xl font-black text-[#171717] dark:text-white mt-1">
                      {result.totalPages}
                    </p>
                    <p className="text-[10px] text-[#737373] mt-0.5">
                      {result.totalActiveCustomers} selected × 2 pages
                    </p>
                  </div>

                  <div className="p-3.5 bg-[#FAFAFA] dark:bg-[#1E1E1E] rounded-xl border border-[#E5E5E5] dark:border-[#2E2E2E] text-center">
                    <p className="text-[10px] font-extrabold uppercase text-[#16A34A]">Proofs Embedded</p>
                    <p className="text-xl font-black text-[#16A34A] mt-1">
                      {result.embeddedImagesCount}
                    </p>
                    <p className="text-[10px] text-[#737373] mt-0.5">Real image bytes</p>
                  </div>

                  <div className="p-3.5 bg-[#FAFAFA] dark:bg-[#1E1E1E] rounded-xl border border-[#E5E5E5] dark:border-[#2E2E2E] text-center">
                    <p className="text-[10px] font-extrabold uppercase text-[#D97706]">Missing Proofs</p>
                    <p className="text-xl font-black text-[#D97706] mt-1">
                      {result.customersWithMissingDocs.length}
                    </p>
                    <p className="text-[10px] text-[#737373] mt-0.5">Flagged on Page 2</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Modal Footer Actions */}
          <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-t border-[#F1F5F9] dark:border-[#262626] flex flex-wrap items-center justify-between gap-2.5 bg-[#FAFAFA] dark:bg-[#1E1E1E] shrink-0">
            <span className="text-[11px] font-semibold text-[#737373]">
              {step === 'done' && result
                ? `${result.totalPages} pages generated (${result.totalActiveCustomers} selected customers)`
                : step === 'confirm'
                ? `${selectedIds.size} customer(s) (${selectedIds.size * 2} pages) ready`
                : `${selectedIds.size} of ${summary?.totalActiveCustomers || 0} active customers selected`}
            </span>

            <div className="flex items-center gap-2 ml-auto">
              {step === 'select' && (
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 text-xs font-bold text-[#525252] dark:text-[#D4D4D4] hover:bg-[#F1F5F9] dark:hover:bg-[#262626] rounded-xl transition-colors cursor-pointer min-h-[40px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleProceedToConfirmation}
                    disabled={!summary || !isAuthorized || selectedIds.size === 0}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#E31B23] hover:bg-[#C9151C] text-white text-xs font-black rounded-xl shadow-[0_6px_18px_rgba(227,27,35,0.18)] transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer min-h-[40px]"
                  >
                    <FileDown className="w-4 h-4" />
                    <span>Review & Confirm ({selectedIds.size})</span>
                  </button>
                </>
              )}

              {step === 'confirm' && (
                <>
                  <button
                    type="button"
                    onClick={() => setStep('select')}
                    disabled={verifyingProofs}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-[#525252] dark:text-[#D4D4D4] hover:bg-[#F1F5F9] dark:hover:bg-[#262626] rounded-xl transition-colors cursor-pointer min-h-[40px]"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 text-xs font-bold text-[#525252] dark:text-[#D4D4D4] hover:bg-[#F1F5F9] dark:hover:bg-[#262626] rounded-xl transition-colors cursor-pointer min-h-[40px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleStartExport}
                    disabled={verifyingProofs || !verificationResult || selectedIds.size === 0}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#E31B23] hover:bg-[#C9151C] text-white text-xs font-black rounded-xl shadow-[0_6px_18px_rgba(227,27,35,0.18)] transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer min-h-[40px]"
                  >
                    <FileDown className="w-4 h-4" />
                    <span>Generate PDF ({selectedIds.size * 2} Pages)</span>
                  </button>
                </>
              )}

              {step === 'done' && result && (
                <>
                  <button
                    type="button"
                    onClick={handleDownloadAgain}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white dark:bg-[#262626] hover:bg-[#F5F5F5] text-[#171717] dark:text-white border border-[#E5E5E5] dark:border-[#333] text-xs font-black rounded-xl transition-all shadow-xs cursor-pointer min-h-[40px]"
                  >
                    <Download className="w-4 h-4 text-[#E31B23]" />
                    <span>Download Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-5 py-2.5 bg-[#E31B23] hover:bg-[#C9151C] text-white text-xs font-black rounded-xl shadow-xs transition-all cursor-pointer min-h-[40px]"
                  >
                    Done
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};

import React, { useState, useEffect } from 'react';
import {
  getSupplierPurchases,
  createSupplierPurchase,
  updateSupplierPurchase,
  deleteSupplierPurchase,
  cancelSupplierPurchase,
  addSupplierPayment,
  checkDuplicateInvoice,
  getSupplierCompanies,
  createSupplierCompany,
  uploadSupplierBillFile,
  getSupplierCylinderDeposits,
  recordSupplierEmptyReturn,
} from '../lib/supplierDb';
import {
  exportSupplierPurchasesExcel,
  exportSupplierPurchasesPdf,
  exportSupplierPurchasesCsv,
} from '../lib/supplierExport';
import { getCylinderTypes, getAgencySettings, getTodayKolkataDate, isValidUUID } from '../lib/db';
import { analyzeSupplierBill, type ExtractedBillData } from '../lib/ocr';
import type {
  SupplierPurchase,
  CylinderType,
  SupplierCompany,
  SupplierCylinderDeposit,
  AgencySettings,
} from '../types/database.types';
import { useToast } from '../context/ToastContext';
import { useModalEscape } from '../hooks/useModalEscape';
import { ModalPortal } from '../components/common/ModalPortal';
import {
  ShoppingBag,
  Search,
  CheckCircle2,
  AlertTriangle,
  Upload,
  Building2,
  X,
  FileCheck,
  RefreshCw,
  Plus,
  Trash2,
  FileText,
  Pencil,
  AlertCircle,
  Ban,
  Download,
  FileSpreadsheet,
  ChevronDown,
} from 'lucide-react';

interface PurchaseLineItem {
  cylinder_type_id: string;
  sizeLabel: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  empty_returned_qty: number;
  empty_unreturned_qty: number;
  deposit_per_cylinder: number;
  deposit_amount: number;
}

const generateFallbackInvoiceNumber = (): string => `MAN-${Date.now().toString().slice(-6)}`;

export const SupplierPurchases: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'invoices' | 'deposits' | 'suppliers'>('invoices');
  const [purchases, setPurchases] = useState<SupplierPurchase[]>([]);
  const [deposits, setDeposits] = useState<SupplierCylinderDeposit[]>([]);
  const [depositsMigrationPending, setDepositsMigrationPending] = useState(false);
  const [cylinderTypes, setCylinderTypes] = useState<CylinderType[]>([]);
  const [supplierCompanies, setSupplierCompanies] = useState<SupplierCompany[]>([]);
  const [agencySettings, setAgencySettings] = useState<AgencySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'confirmed' | 'draft' | 'cancelled'>('all');

  const { showSuccess, showError } = useToast();

  // Create Modal State
  const [isPurchaseModalOpen, setIsPurchaseModalOpen] = useState(false);
  const [entryMode, setEntryMode] = useState<'upload' | 'manual'>('upload');
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [selectedPurchase, setSelectedPurchase] = useState<SupplierPurchase | null>(null);

  // Deposit Settlement Modal State
  const [settlingDeposit, setSettlingDeposit] = useState<SupplierCylinderDeposit | null>(null);
  const [settleReturnQty, setSettleReturnQty] = useState<number>(1);
  const [settleType, setSettleType] = useState<'cash_refund' | 'bank_refund' | 'adjusted_against_purchase' | 'empty_returned_only'>('bank_refund');
  const [settleAmount, setSettleAmount] = useState<number>(0);
  const [settleDate, setSettleDate] = useState<string>(getTodayKolkataDate());
  const [settleNotes, setSettleNotes] = useState('');

  // Standalone Add Supplier Modal State
  const [isAddSupplierModalOpen, setIsAddSupplierModalOpen] = useState(false);
  const [newSupCompanyName, setNewSupCompanyName] = useState('');
  const [newSupContact, setNewSupContact] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');
  const [newSupEmail, setNewSupEmail] = useState('');
  const [newSupAddress, setNewSupAddress] = useState('');
  const [newSupGstin, setNewSupGstin] = useState('');

  // Edit Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<SupplierPurchase | null>(null);
  const [editSupplierName, setEditSupplierName] = useState('');
  const [editCompanyId, setEditCompanyId] = useState('');
  const [editInvoiceNumber, setEditInvoiceNumber] = useState('');
  const [editInvoiceDate, setEditInvoiceDate] = useState('');
  const [editTaxAmount, setEditTaxAmount] = useState<number | ''>(0);
  const [editNotes, setEditNotes] = useState('');
  const [editItems, setEditItems] = useState<PurchaseLineItem[]>([]);

  // Delete / Void Modal State
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deletingPurchase, setDeletingPurchase] = useState<SupplierPurchase | null>(null);

  // Modal Escape Key Handlers
  useModalEscape(isPurchaseModalOpen, () => setIsPurchaseModalOpen(false));
  useModalEscape(isEditModalOpen, () => setIsEditModalOpen(false));
  useModalEscape(isDeleteModalOpen, () => setIsDeleteModalOpen(false));
  useModalEscape(isPaymentModalOpen, () => setIsPaymentModalOpen(false));
  useModalEscape(Boolean(settlingDeposit), () => setSettlingDeposit(null));
  useModalEscape(isAddSupplierModalOpen, () => setIsAddSupplierModalOpen(false));

  // Export State
  const [isExportDropdownOpen, setIsExportDropdownOpen] = useState(false);

  // Bill Entry Form State (no hardcoded supplier defaults)
  const [uploadStep, setUploadStep] = useState<'select' | 'analyzing' | 'review'>('select');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [extractedData, setExtractedData] = useState<ExtractedBillData | null>(null);
  const [supplierName, setSupplierName] = useState('');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [isAddingNewSupplier, setIsAddingNewSupplier] = useState(false);
  const [newSupplierContact, setNewSupplierContact] = useState('');
  const [newSupplierPhone, setNewSupplierPhone] = useState('');
  const [newSupplierGstin, setNewSupplierGstin] = useState('');

  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(getTodayKolkataDate());
  const [taxAmount, setTaxAmount] = useState<number | ''>(0);
  const [additionalCharges, setAdditionalCharges] = useState<number | ''>(0);
  const [discountAmount, setDiscountAmount] = useState<number | ''>(0);
  const [amountPaid, setAmountPaid] = useState<number | ''>(0);
  const [initialPaymentMethod, setInitialPaymentMethod] = useState<'bank_transfer' | 'upi' | 'cash' | 'other'>('bank_transfer');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<PurchaseLineItem[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [extractError, setExtractError] = useState('');
  const [duplicateWarning, setDuplicateWarning] = useState('');

  // Payment Modal State
  const [paymentAmount, setPaymentAmount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<'bank_transfer' | 'upi' | 'cash' | 'other'>('bank_transfer');
  const [paymentDate, setPaymentDate] = useState(getTodayKolkataDate());
  const [paymentNotes, setPaymentNotes] = useState('');

  const loadData = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [list, cTypes, companies, settings, depRes] = await Promise.all([
        getSupplierPurchases(),
        getCylinderTypes(),
        getSupplierCompanies(),
        getAgencySettings().catch(() => null),
        getSupplierCylinderDeposits().catch(() => ({ deposits: [], migrationPending: true })),
      ]);
      setPurchases(list);
      setCylinderTypes(cTypes);
      setSupplierCompanies(companies);
      setAgencySettings(settings);
      setDeposits(depRes.deposits);
      setDepositsMigrationPending(depRes.migrationPending);
      if (companies.length > 0 && !selectedCompanyId) {
        setSelectedCompanyId(companies[0].id);
        setSupplierName(companies[0].company_name);
      }
    } catch (e: any) {
      console.error('Failed to load supplier purchases:', e);
      setLoadError(e.message || 'Failed to load supplier purchases from database');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const getBuyingPriceForCylinder = (ct: CylinderType): number => {
    if (ct.default_buying_price !== undefined && ct.default_buying_price > 0) {
      return ct.default_buying_price;
    }
    const w = Math.round(ct.weight_kg);
    if (agencySettings) {
      if (w === 4 && agencySettings.default_buying_price_4kg > 0) return agencySettings.default_buying_price_4kg;
      if (w === 12 && agencySettings.default_buying_price_12kg > 0) return agencySettings.default_buying_price_12kg;
      if (w === 17 && agencySettings.default_buying_price_17kg > 0) return agencySettings.default_buying_price_17kg;
      if (w === 21 && agencySettings.default_buying_price_21kg > 0) return agencySettings.default_buying_price_21kg;
      if (w === 33 && agencySettings.default_buying_price_33kg && agencySettings.default_buying_price_33kg > 0) {
        return agencySettings.default_buying_price_33kg;
      }
    }
    switch (w) {
      case 4:
        return 600;
      case 12:
        return 1625;
      case 17:
        return 2380;
      case 21:
        return 2940;
      case 33:
        return 4500;
      default:
        return Math.round(ct.default_price * 0.9) || 0;
    }
  };

  const getDepositForCylinder = (ct: CylinderType): number => {
    if (ct.default_deposit !== undefined && ct.default_deposit > 0) return ct.default_deposit;
    const w = Math.round(ct.weight_kg);
    if (agencySettings) {
      if (w === 4) return agencySettings.default_deposit_4kg || 1000;
      if (w === 12) return agencySettings.default_deposit_12kg || 2000;
      if (w === 17) return agencySettings.default_deposit_17kg || 2500;
      if (w === 21) return agencySettings.default_deposit_21kg || 3000;
      if (w === 33) return agencySettings.default_deposit_33kg || 4000;
    }
    return 0;
  };

  // Initialize a default manual line item from loaded cylinder types
  const createDefaultLineItem = (types: CylinderType[]): PurchaseLineItem => {
    const firstType = types.length > 0 ? types[0] : null;
    const bp = firstType ? getBuyingPriceForCylinder(firstType) : 0;
    const qty = 10;
    return {
      cylinder_type_id: firstType ? firstType.id : '',
      sizeLabel: firstType ? firstType.name : 'Cylinder',
      quantity: qty,
      unit_price: bp,
      total_price: qty * bp,
      empty_returned_qty: qty,
      empty_unreturned_qty: 0,
      deposit_per_cylinder: firstType ? getDepositForCylinder(firstType) : 0,
      deposit_amount: 0,
    };
  };

  const openModal = (mode: 'upload' | 'manual') => {
    setEntryMode(mode);
    setUploadStep(mode === 'upload' ? 'select' : 'review');
    setSelectedFile(null);
    setExtractError('');
    setDuplicateWarning('');
    setInvoiceNumber(mode === 'manual' ? `INV-${Date.now().toString().slice(-4)}` : '');
    setInvoiceDate(getTodayKolkataDate());
    setNotes('');
    setTaxAmount(0);
    setAdditionalCharges(0);
    setDiscountAmount(0);
    setAmountPaid(0);
    setInitialPaymentMethod('bank_transfer');

    if (supplierCompanies.length > 0) {
      setIsAddingNewSupplier(false);
      setSelectedCompanyId(supplierCompanies[0].id);
      setSupplierName(supplierCompanies[0].company_name);
    } else {
      setIsAddingNewSupplier(true);
      setSelectedCompanyId('');
      setSupplierName('');
    }

    if (mode === 'manual') {
      setItems([createDefaultLineItem(cylinderTypes)]);
    } else {
      setItems([]);
    }

    setIsPurchaseModalOpen(true);
  };

  // Line item manipulation
  const handleAddLineItem = () => {
    setItems((prev) => [...prev, createDefaultLineItem(cylinderTypes)]);
  };

  const handleRemoveLineItem = (index: number) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleCylinderTypeSelect = (index: number, cylinderTypeId: string) => {
    const matched = cylinderTypes.find((ct) => ct.id === cylinderTypeId);
    if (!matched) return;

    const bp = getBuyingPriceForCylinder(matched);
    const dep = getDepositForCylinder(matched);
    setItems((prev) => {
      const copy = [...prev];
      const cur = copy[index];
      const unret = cur.empty_unreturned_qty || 0;
      copy[index] = {
        ...cur,
        cylinder_type_id: matched.id,
        sizeLabel: matched.name,
        unit_price: bp,
        total_price: (Number(cur.quantity) || 0) * bp,
        deposit_per_cylinder: dep,
        deposit_amount: unret * dep,
      };
      return copy;
    });
  };

  const handleUpdateItem = (
    index: number,
    field: 'quantity' | 'unit_price' | 'empty_returned_qty' | 'empty_unreturned_qty' | 'deposit_per_cylinder',
    val: number
  ) => {
    setItems((prev) => {
      const updated = [...prev];
      const target = { ...updated[index] };
      if (field === 'quantity') {
        target.quantity = Math.max(1, val);
        if (target.empty_returned_qty > target.quantity) {
          target.empty_returned_qty = target.quantity;
        }
        target.empty_unreturned_qty = Math.max(0, target.quantity - target.empty_returned_qty);
      } else if (field === 'empty_returned_qty') {
        target.empty_returned_qty = Math.min(target.quantity, Math.max(0, val));
        target.empty_unreturned_qty = Math.max(0, target.quantity - target.empty_returned_qty);
      } else if (field === 'empty_unreturned_qty') {
        target.empty_unreturned_qty = Math.min(target.quantity - target.empty_returned_qty, Math.max(0, val));
      } else if (field === 'deposit_per_cylinder') {
        target.deposit_per_cylinder = Math.max(0, val);
      } else {
        target.unit_price = Math.max(0, val);
      }
      target.total_price = (Number(target.quantity) || 0) * (Number(target.unit_price) || 0);
      target.deposit_amount = (Number(target.empty_unreturned_qty) || 0) * (Number(target.deposit_per_cylinder) || 0);
      updated[index] = target;
      return updated;
    });
  };

  // -------------------------------------------------------------
  // EDIT PURCHASE HANDLERS
  // -------------------------------------------------------------
  const openEditModal = (p: SupplierPurchase) => {
    setEditingPurchase(p);
    setEditSupplierName(p.supplier_name);
    setEditCompanyId(p.supplier_company_id || '');
    setEditInvoiceNumber(p.invoice_number);
    setEditInvoiceDate(p.invoice_date || new Date().toISOString().split('T')[0]);
    setEditTaxAmount(p.tax_amount || 0);
    setEditNotes(p.notes || '');

    // Populate line items with exact historical snapshot unit_price
    const mappedItems: PurchaseLineItem[] =
      p.items && p.items.length > 0
        ? p.items.map((it) => {
            const found = cylinderTypes.find((ct) => ct.id === it.cylinder_type_id);
            const qty = it.quantity;
            const ret = it.empty_returned_qty ?? 0;
            const unret = it.empty_unreturned_qty ?? 0;
            const depPer = it.deposit_per_cylinder ?? 0;
            return {
              cylinder_type_id: it.cylinder_type_id,
              sizeLabel: found ? found.name : 'Cylinder',
              quantity: qty,
              unit_price: Number(it.unit_price), // CRITICAL: PRESERVE EXACT HISTORICAL PRICE
              total_price: Number(it.total_price || qty * it.unit_price),
              empty_returned_qty: ret,
              empty_unreturned_qty: unret,
              deposit_per_cylinder: depPer,
              deposit_amount: unret * depPer,
            };
          })
        : [createDefaultLineItem(cylinderTypes)];

    setEditItems(mappedItems);
    setIsEditModalOpen(true);
  };

  const handleEditAddLineItem = () => {
    setEditItems((prev) => [...prev, createDefaultLineItem(cylinderTypes)]);
  };

  const handleEditRemoveLineItem = (index: number) => {
    if (editItems.length <= 1) return;
    setEditItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleEditCylinderTypeSelect = (index: number, cylinderTypeId: string) => {
    const matched = cylinderTypes.find((ct) => ct.id === cylinderTypeId);
    if (!matched) return;

    const bp = getBuyingPriceForCylinder(matched);
    setEditItems((prev) => {
      const copy = [...prev];
      copy[index] = {
        ...copy[index],
        cylinder_type_id: matched.id,
        sizeLabel: matched.name,
        unit_price: bp,
        total_price: (Number(copy[index].quantity) || 0) * bp,
      };
      return copy;
    });
  };

  const handleEditUpdateItem = (index: number, field: 'quantity' | 'unit_price', val: number) => {
    setEditItems((prev) => {
      const updated = [...prev];
      const target = { ...updated[index], [field]: val };
      target.total_price = (Number(target.quantity) || 0) * (Number(target.unit_price) || 0);
      updated[index] = target;
      return updated;
    });
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPurchase || submitting) return;

    if (editItems.length === 0) {
      showError('Please add at least one cylinder line item.');
      return;
    }

    if (editItems.some((it) => !it.cylinder_type_id || !isValidUUID(it.cylinder_type_id))) {
      showError('Please select a valid cylinder type for every line item.');
      return;
    }

    if (editItems.some((it) => it.quantity <= 0 || isNaN(it.quantity))) {
      showError('All cylinder quantities must be positive integers (1 or greater).');
      return;
    }

    if (editItems.some((it) => it.unit_price < 0 || isNaN(it.unit_price))) {
      showError('Cylinder unit buying prices cannot be negative.');
      return;
    }

    const editSubtotal = editItems.reduce((acc, it) => acc + (it.total_price || 0), 0);
    const editTotal = editSubtotal + Number(editTaxAmount || 0);
    const paidAmount = Number(editingPurchase.amount_paid || 0);

    if (editTotal < paidAmount) {
      showError(`Purchase total (₹${editTotal.toLocaleString('en-IN')}) cannot be lower than the amount already paid (₹${paidAmount.toLocaleString('en-IN')}).`);
      return;
    }

    setSubmitting(true);
    try {
      await updateSupplierPurchase({
        id: editingPurchase.id,
        supplier_name: editSupplierName.trim(),
        supplier_company_id: editCompanyId || null,
        invoice_number: editInvoiceNumber.trim(),
        invoice_date: editInvoiceDate,
        tax_amount: Number(editTaxAmount || 0),
        notes: editNotes.trim() || undefined,
        items: editItems.map((it) => ({
          cylinder_type_id: it.cylinder_type_id,
          quantity: Number(it.quantity),
          unit_price: Number(it.unit_price),
          tax_amount: 0,
          total_price: Number(it.quantity) * Number(it.unit_price),
        })),
      });

      setIsEditModalOpen(false);
      setEditingPurchase(null);
      await loadData();
      showSuccess('Supplier purchase updated successfully');
    } catch (err: any) {
      showError(err.message || 'Failed to update supplier purchase');
    } finally {
      setSubmitting(false);
    }
  };

  // -------------------------------------------------------------
  // DELETE / VOID PURCHASE HANDLERS
  // -------------------------------------------------------------
  const openDeleteModal = (p: SupplierPurchase) => {
    setDeletingPurchase(p);
    setIsDeleteModalOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!deletingPurchase || submitting) return;
    setSubmitting(true);
    try {
      await deleteSupplierPurchase(deletingPurchase.id);
      setIsDeleteModalOpen(false);
      setDeletingPurchase(null);
      await loadData();
      showSuccess('Supplier purchase deleted successfully');
    } catch (err: any) {
      showError(err.message || 'Failed to delete supplier purchase');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelConfirm = async () => {
    if (!deletingPurchase || submitting) return;
    setSubmitting(true);
    try {
      await cancelSupplierPurchase(deletingPurchase.id, 'Voided by administrator');
      setIsDeleteModalOpen(false);
      setDeletingPurchase(null);
      await loadData();
      showSuccess('Supplier purchase cancelled / voided successfully');
    } catch (err: any) {
      showError(err.message || 'Failed to cancel supplier purchase');
    } finally {
      setSubmitting(false);
    }
  };

  // Filtered Purchases
  const filteredPurchases = purchases.filter((p) => {
    const matchesSearch =
      p.invoice_number.toLowerCase().includes(search.toLowerCase()) ||
      p.supplier_name.toLowerCase().includes(search.toLowerCase()) ||
      p.purchase_code.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || p.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  // Totals calculations (exclude cancelled purchases from financial KPIs)
  const confirmedPurchases = purchases.filter((p) => p.status !== 'cancelled');
  const totalPurchasesMonth = confirmedPurchases.reduce((sum, p) => sum + Number(p.total_amount || 0), 0);
  const totalPaidMonth = confirmedPurchases.reduce((sum, p) => sum + Number(p.amount_paid || 0), 0);
  const totalOutstandingPayable = confirmedPurchases.reduce((sum, p) => sum + Number(p.outstanding_amount || 0), 0);
  const totalOutstandingDeposits = deposits
    .filter((d) => d.status === 'open' || d.status === 'partially_settled')
    .reduce((sum, d) => sum + Number(d.outstanding_deposit || 0), 0);
  const totalPendingEmptyReturns = deposits
    .filter((d) => d.status === 'open' || d.status === 'partially_settled')
    .reduce((sum, d) => sum + Number(d.pending_return_qty || 0), 0);

  const subtotal = items.reduce((sum, it) => sum + it.total_price, 0);
  const depositTotal = items.reduce((sum, it) => sum + (it.empty_unreturned_qty * it.deposit_per_cylinder), 0);
  const totalAmount = Math.max(
    0,
    subtotal +
      Number(taxAmount || 0) +
      Number(additionalCharges || 0) -
      Number(discountAmount || 0) +
      depositTotal
  );

  // Upload & File Drop Handler
  const handleFileSelected = async (file: File) => {
    setSelectedFile(file);
    setUploadStep('analyzing');
    setExtractError('');
    setDuplicateWarning('');

    try {
      const extracted: ExtractedBillData = await analyzeSupplierBill(file);
      setExtractedData(extracted);

      // Build editable items array using loaded cylinder types with Buying Price
      const mappedItems: PurchaseLineItem[] = extracted.items.map((it) => {
        const found = cylinderTypes.find((ct) => ct.name.toLowerCase().includes(it.cylinder_size.toLowerCase()));
        const resolvedUnitPrice = it.unit_price > 0 ? it.unit_price : (found ? getBuyingPriceForCylinder(found) : 0);
        const qty = Math.max(1, it.quantity);
        return {
          cylinder_type_id: found ? found.id : cylinderTypes[0]?.id || '',
          sizeLabel: it.cylinder_size,
          quantity: qty,
          unit_price: resolvedUnitPrice,
          total_price: qty * resolvedUnitPrice,
          empty_returned_qty: qty,
          empty_unreturned_qty: 0,
          deposit_per_cylinder: found ? getDepositForCylinder(found) : 0,
          deposit_amount: 0,
        };
      });

      if (mappedItems.length === 0 && cylinderTypes.length > 0) {
        mappedItems.push(createDefaultLineItem(cylinderTypes));
      }

      const extractedSuppName = extracted.supplier_name.value.trim();
      const extractedInvNum = extracted.invoice_number.value.trim();
      const extractedInvDate = extracted.invoice_date.value || new Date().toISOString().split('T')[0];
      const extractedTax = extracted.tax_amount.value || 0;

      if (extractedSuppName) {
        setSupplierName(extractedSuppName);
        // Check if supplier exists in existing companies
        const matchedComp = supplierCompanies.find(
          (c) => c.company_name.toLowerCase() === extractedSuppName.toLowerCase()
        );
        if (matchedComp) {
          setSelectedCompanyId(matchedComp.id);
        } else {
          setSelectedCompanyId('');
          setIsAddingNewSupplier(true);
        }
      }

      if (extracted.supplier_gstin?.value) {
        setNewSupplierGstin(extracted.supplier_gstin.value);
      }

      setInvoiceNumber(extractedInvNum);
      setInvoiceDate(extractedInvDate);
      setTaxAmount(extractedTax);
      setItems(mappedItems);

      // Check duplicate invoice detection
      if (extractedInvNum && (extractedSuppName || supplierName)) {
        const checkName = extractedSuppName || supplierName;
        const isDuplicate = await checkDuplicateInvoice(checkName, extractedInvNum);
        if (isDuplicate) {
          setDuplicateWarning(`Invoice #${extractedInvNum} from ${checkName} is already recorded in the system!`);
        }
      }

      setUploadStep('review');
    } catch (e: any) {
      console.error('OCR Extraction failed:', e);
      setExtractError(e.message || 'Failed to extract text from bill image');
      setUploadStep('select');
    }
  };

  // Confirm and save purchase (Common service for both Manual Entry and OCR Review)
  const handleConfirmSupplierPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (items.length === 0) {
      showError('Please add at least one cylinder line item.');
      return;
    }

    if (items.some((it) => !it.cylinder_type_id || !isValidUUID(it.cylinder_type_id))) {
      showError('Please select a valid cylinder type for every line item.');
      return;
    }

    if (items.some((it) => it.quantity <= 0 || isNaN(it.quantity))) {
      showError('All cylinder quantities must be positive integers (1 or greater).');
      return;
    }

    if (items.some((it) => it.unit_price < 0 || isNaN(it.unit_price))) {
      showError('Cylinder unit buying prices cannot be negative.');
      return;
    }

    const finalSupplierName = supplierName.trim();
    let finalCompanyId = selectedCompanyId;

    setSubmitting(true);
    try {
      // 1. Create supplier company if adding new
      if (isAddingNewSupplier && finalSupplierName) {
        try {
          const newComp = await createSupplierCompany({
            company_name: finalSupplierName,
            contact_person: newSupplierContact.trim() || undefined,
            phone: newSupplierPhone.trim() || undefined,
            gstin: newSupplierGstin.trim() || undefined,
          });
          finalCompanyId = newComp.id;
        } catch (compErr: any) {
          console.warn('Company creation notice:', compErr.message);
        }
      }

      // 2. Upload file if present (OCR mode)
      let storagePath: string | undefined = undefined;
      if (selectedFile) {
        try {
          storagePath = await uploadSupplierBillFile(selectedFile);
        } catch (e) {
          console.warn('Bill upload notice:', e);
        }
      }

      // 3. Common Purchase Creation Service
      await createSupplierPurchase({
        supplier_name: finalSupplierName,
        supplier_company_id: finalCompanyId || undefined,
        purchase_source: entryMode === 'manual' ? 'manual' : 'ocr_upload',
        invoice_number: invoiceNumber.trim() || generateFallbackInvoiceNumber(),
        invoice_date: invoiceDate,
        subtotal,
        tax_amount: Number(taxAmount || 0),
        additional_charges: Number(additionalCharges || 0),
        discount_amount: Number(discountAmount || 0),
        deposit_total: depositTotal,
        total_amount: totalAmount,
        amount_paid: Number(amountPaid || 0),
        payment_method: initialPaymentMethod,
        notes: notes.trim() || undefined,
        bill_storage_path: storagePath,
        status: 'confirmed',
        items: items.map((i) => ({
          cylinder_type_id: i.cylinder_type_id,
          quantity: Number(i.quantity),
          unit_price: Number(i.unit_price),
          total_price: Number(i.quantity * i.unit_price),
          empty_returned_qty: Number(i.empty_returned_qty) || 0,
          empty_unreturned_qty: Number(i.empty_unreturned_qty) || 0,
          deposit_per_cylinder: Number(i.deposit_per_cylinder) || 0,
        })),
        extraction_info: selectedFile
          ? {
              file_name: selectedFile.name,
              extracted_at: new Date().toISOString(),
            }
          : undefined,
      });

      setIsPurchaseModalOpen(false);
      await loadData();
      showSuccess('Supplier purchase, inventory, and deposit records saved!');
    } catch (err: any) {
      showError(err.message || 'Failed to save supplier purchase');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSettleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlingDeposit || submitting) return;
    setSubmitting(true);
    try {
      await recordSupplierEmptyReturn({
        supplier_deposit_id: settlingDeposit.id,
        return_qty: Number(settleReturnQty) || 0,
        settlement_type: settleType,
        settlement_amount: settleType === 'empty_returned_only' ? 0 : Number(settleAmount) || 0,
        settlement_date: settleDate,
        notes: settleNotes.trim() || undefined,
      });
      setSettlingDeposit(null);
      await loadData();
      showSuccess('Supplier empty return & deposit settlement recorded!');
    } catch (err: any) {
      showError(err.message || 'Failed to settle supplier deposit');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateStandaloneSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupCompanyName.trim() || submitting) return;
    setSubmitting(true);
    try {
      await createSupplierCompany({
        company_name: newSupCompanyName.trim(),
        contact_person: newSupContact.trim() || undefined,
        phone: newSupPhone.trim() || undefined,
        email: newSupEmail.trim() || undefined,
        address: newSupAddress.trim() || undefined,
        gstin: newSupGstin.trim() || undefined,
      });
      setIsAddSupplierModalOpen(false);
      setNewSupCompanyName('');
      setNewSupContact('');
      setNewSupPhone('');
      setNewSupEmail('');
      setNewSupAddress('');
      setNewSupGstin('');
      await loadData();
      showSuccess('Supplier added to directory!');
    } catch (err: any) {
      showError(err.message || 'Failed to add supplier');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPurchase || submitting) return;
    if (paymentAmount <= 0) {
      showError('Please enter a valid payment amount.');
      return;
    }

    setSubmitting(true);
    try {
      await addSupplierPayment({
        supplier_purchase_id: selectedPurchase.id,
        amount: paymentAmount,
        payment_method: paymentMethod,
        payment_date: paymentDate,
        notes: paymentNotes,
      });

      setIsPaymentModalOpen(false);
      setSelectedPurchase(null);
      await loadData();
      showSuccess('Supplier payment recorded successfully!');
    } catch (err: any) {
      showError(err.message || 'Failed to record supplier payment');
    } finally {
      setSubmitting(false);
    }
  };

  // Export Handler (Respects active search and status filter)
  const handleExport = (format: 'excel' | 'pdf' | 'csv') => {
    setIsExportDropdownOpen(false);

    if (filteredPurchases.length === 0) {
      showError('No supplier purchases available to export.');
      return;
    }

    try {
      const filterInfo = {
        search: search.trim() || undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
      };

      if (format === 'excel') {
        exportSupplierPurchasesExcel(filteredPurchases, cylinderTypes, filterInfo);
      } else if (format === 'pdf') {
        exportSupplierPurchasesPdf(filteredPurchases, cylinderTypes, filterInfo);
      } else if (format === 'csv') {
        exportSupplierPurchasesCsv(filteredPurchases, cylinderTypes, filterInfo);
      }

      showSuccess('Supplier purchase export generated successfully');
    } catch (err: any) {
      console.error('Export error:', err);
      showError(err.message || 'Failed to generate export');
    }
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-[#171717] dark:text-white tracking-tight flex items-center gap-2.5">
            <Building2 className="w-7 h-7 text-[#E31B23]" />
            <span>Supplier Stock Purchases</span>
          </h1>
          <p className="text-sm font-medium text-[#525252] dark:text-[#A3A3A3] mt-0.5">
            Manage supplier stock purchases, empty cylinder returns, refundable deposits &amp; supplier settlements
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          {/* Export Dropdown Menu (Secondary Button) */}
          <div className="relative">
            <button
              onClick={() => setIsExportDropdownOpen(!isExportDropdownOpen)}
              className="flex items-center justify-center gap-2 bg-white dark:bg-[#1F1F1F] hover:bg-[#F8FAFC] dark:hover:bg-[#262626] text-[#171717] dark:text-white border border-[#E5E7EB] dark:border-[#2A2A2A] font-bold text-xs px-3.5 py-2.5 rounded-xl shadow-2xs transition-all active:scale-98 shrink-0 min-h-[44px]"
              title="Export Supplier Purchases"
              aria-label="Export Supplier Purchases"
            >
              <Download className="w-4 h-4 text-[#E31B23]" />
              <span>Export</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isExportDropdownOpen ? 'rotate-180' : ''}`} />
            </button>

            {isExportDropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setIsExportDropdownOpen(false)}
                />
                <div className="absolute right-0 mt-1.5 w-60 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl shadow-xl z-30 py-1.5 text-xs font-bold overflow-hidden animate-in fade-in duration-150">
                  <button
                    onClick={() => handleExport('excel')}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[#F8FAFC] dark:hover:bg-[#262626] flex items-center gap-2.5 text-[#171717] dark:text-white transition-colors"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <div>
                      <span className="block font-bold">Export as Excel (.xlsx)</span>
                      <span className="block text-xs text-[#737373] dark:text-[#A3A3A3] font-normal">Summary, Items & Payments</span>
                    </div>
                  </button>
                  <button
                    onClick={() => handleExport('pdf')}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[#F8FAFC] dark:hover:bg-[#262626] flex items-center gap-2.5 text-[#171717] dark:text-white transition-colors border-t border-[#F1F1F1] dark:border-[#262626]"
                  >
                    <FileText className="w-4 h-4 text-[#E31B23] shrink-0" />
                    <div>
                      <span className="block font-bold">Export as PDF (.pdf)</span>
                      <span className="block text-xs text-[#737373] dark:text-[#A3A3A3] font-normal">Official Formatted Ledger</span>
                    </div>
                  </button>
                  <button
                    onClick={() => handleExport('csv')}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[#F8FAFC] dark:hover:bg-[#262626] flex items-center gap-2.5 text-[#171717] dark:text-white transition-colors border-t border-[#F1F1F1] dark:border-[#262626]"
                  >
                    <Download className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <div>
                      <span className="block font-bold">Export as CSV (.csv)</span>
                      <span className="block text-xs text-[#737373] dark:text-[#A3A3A3] font-normal">Detailed Line-Item Ledger</span>
                    </div>
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Secondary Action: Upload Bill (OCR) */}
          <button
            onClick={() => openModal('upload')}
            className="flex items-center justify-center gap-2 bg-white dark:bg-[#1F1F1F] hover:bg-[#F8FAFC] dark:hover:bg-[#262626] text-[#171717] dark:text-white border border-[#E5E7EB] dark:border-[#2A2A2A] font-bold text-xs px-4 py-2.5 rounded-xl shadow-2xs transition-all active:scale-98 shrink-0 min-h-[44px]"
            aria-label="Upload Bill using OCR"
          >
            <Upload className="w-4 h-4 text-[#E31B23]" />
            <span>Upload Bill (OCR)</span>
          </button>

          {/* Primary Action: Manual Entry (Visually Dominant) */}
          <button
            onClick={() => openModal('manual')}
            className="flex items-center justify-center gap-2 bg-[#E31B23] hover:bg-[#C9151C] text-white font-black text-xs px-4 py-2.5 rounded-xl shadow-[0_4px_14px_rgba(227,27,35,0.16)] transition-all active:scale-98 shrink-0 min-h-[44px]"
            aria-label="Add Supplier Purchase Manual Entry"
          >
            <Plus className="w-4 h-4 text-white" />
            <span>Manual Entry</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Cards (Confirmed purchases only, refundable deposits tracked separately) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-4 sm:p-5 rounded-2xl shadow-xs">
          <div className="flex items-center justify-between text-[#737373] mb-2">
            <span className="text-xs font-bold text-[#525252] dark:text-[#A3A3A3]">Confirmed Purchases</span>
            <div className="w-10 h-10 rounded-xl bg-[#FFF1F2] dark:bg-rose-950/40 text-[#E31B23] border border-[#FECDD3] dark:border-red-900/40 flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-[#171717] dark:text-white tracking-tight">₹{totalPurchasesMonth.toLocaleString('en-IN')}</p>
          <span className="text-xs font-medium text-[#737373] dark:text-[#A3A3A3] mt-1 block">{confirmedPurchases.length} active supplier invoices</span>
        </div>

        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-4 sm:p-5 rounded-2xl shadow-xs">
          <div className="flex items-center justify-between text-[#737373] mb-2">
            <span className="text-xs font-bold text-[#525252] dark:text-[#A3A3A3]">Supplier Payments Paid</span>
            <div className="w-10 h-10 rounded-xl bg-[#ECFDF5] dark:bg-emerald-950/40 text-[#059669] border border-emerald-200/60 dark:border-emerald-900/40 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-[#059669] dark:text-emerald-400 tracking-tight">₹{totalPaidMonth.toLocaleString('en-IN')}</p>
          <span className="text-xs font-medium text-[#737373] dark:text-[#A3A3A3] mt-1 block">Paid against supplier invoices</span>
        </div>

        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-4 sm:p-5 rounded-2xl shadow-xs">
          <div className="flex items-center justify-between text-[#737373] mb-2">
            <span className="text-xs font-bold text-[#525252] dark:text-[#A3A3A3]">Supplier Outstanding</span>
            <div className="w-10 h-10 rounded-xl bg-[#FFFBEB] dark:bg-amber-950/40 text-[#D97706] border border-amber-200/60 dark:border-amber-900/40 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-[#D97706] dark:text-amber-400 tracking-tight">₹{totalOutstandingPayable.toLocaleString('en-IN')}</p>
          <span className="text-xs font-medium text-[#737373] dark:text-[#A3A3A3] mt-1 block">Pending supplier invoice balance</span>
        </div>

        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-4 sm:p-5 rounded-2xl shadow-xs">
          <div className="flex items-center justify-between text-[#737373] mb-2">
            <span className="text-xs font-bold text-[#525252] dark:text-[#A3A3A3]">Refundable Deposits</span>
            <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] dark:bg-blue-950/40 text-[#2563EB] border border-blue-200/60 dark:border-blue-900/40 flex items-center justify-center">
              <RefreshCw className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-[#2563EB] dark:text-blue-400 tracking-tight">₹{totalOutstandingDeposits.toLocaleString('en-IN')}</p>
          <span className="text-xs font-medium text-[#737373] dark:text-[#A3A3A3] mt-1 block">{totalPendingEmptyReturns} pending empty cylinder returns</span>
        </div>
      </div>

      {/* Module Sub-Tabs: Invoices | Cylinder Deposits & Returns | Suppliers Directory */}
      <div className="flex items-center gap-2 border-b border-[#E5E7EB] dark:border-[#2A2A2A] pb-2 overflow-x-auto scrollbar-none text-xs font-black">
        {[
          { id: 'invoices', label: `Purchase Invoices (${purchases.length})` },
          { id: 'deposits', label: `Cylinder Deposits & Returns (${deposits.length})` },
          { id: 'suppliers', label: `Suppliers Directory (${supplierCompanies.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id as any)}
            className={`px-4 py-2 min-h-[40px] rounded-xl whitespace-nowrap transition-all cursor-pointer ${
              activeTab === t.id
                ? 'bg-[#E31B23] text-white shadow-xs'
                : 'bg-white dark:bg-[#171717] text-[#525252] dark:text-[#D4D4D4] border border-[#E5E7EB] dark:border-[#2A2A2A] hover:border-[#E31B23]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'deposits' ? (
        <div className="space-y-4">
          {depositsMigrationPending && (
            <div className="p-4 bg-[#FFFBEB] dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800/50 rounded-2xl text-xs font-bold text-[#92400E] dark:text-amber-300">
              Supplier cylinder deposit settlement tables require applying V2 database migration <span className="font-mono">20261202000002_v2_inventory_supplier_expenses_and_finance.sql</span>.
            </div>
          )}
          <div className="saas-card bg-white dark:bg-[#171717] rounded-2xl border border-[#E5E7EB] dark:border-[#2A2A2A] shadow-xs overflow-hidden">
            {deposits.length === 0 ? (
              <div className="p-10 text-center text-xs font-semibold text-[#737373]">
                No pending supplier cylinder deposits or unreturned empty cylinder obligations recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto w-full">
                <table className="w-full min-w-[880px] text-left border-collapse text-xs font-semibold">
                  <thead>
                    <tr className="bg-[#FAFAFA] dark:bg-[#1F1F1F] border-b border-[#E5E7EB] dark:border-[#2A2A2A] font-bold text-[#525252] dark:text-[#A3A3A3]">
                      <th className="py-3.5 px-4">Date</th>
                      <th className="py-3.5 px-4">Supplier</th>
                      <th className="py-3.5 px-4">Cylinder Type</th>
                      <th className="py-3.5 px-3 text-right">Pending Returns</th>
                      <th className="py-3.5 px-3 text-right">Deposit Paid</th>
                      <th className="py-3.5 px-3 text-right">Refunded / Adj.</th>
                      <th className="py-3.5 px-3 text-right">Outstanding Dep.</th>
                      <th className="py-3.5 px-3">Status</th>
                      <th className="py-3.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F1F1] dark:divide-[#262626]">
                    {deposits.map((dep) => (
                      <tr key={dep.id} className="hover:bg-[#FAFAFA] dark:hover:bg-[#1F1F1F]">
                        <td className="py-3 px-4 font-mono">{dep.deposit_date}</td>
                        <td className="py-3 px-4 font-black text-[#171717] dark:text-white">{dep.supplier_name}</td>
                        <td className="py-3 px-4">{dep.cylinder_type?.name || '-'}</td>
                        <td className="py-3 px-3 text-right font-mono font-black text-[#D97706]">
                          {dep.pending_return_qty} / {dep.initial_unreturned_qty}
                        </td>
                        <td className="py-3 px-3 text-right font-mono">₹{Number(dep.deposit_paid).toLocaleString('en-IN')}</td>
                        <td className="py-3 px-3 text-right font-mono text-[#16A34A]">
                          ₹{(Number(dep.deposit_refunded) + Number(dep.deposit_adjusted)).toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-black text-[#2563EB]">
                          ₹{Number(dep.outstanding_deposit).toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-3">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-[#F1F5F9] dark:bg-[#262626]">
                            {dep.status.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {(dep.status === 'open' || dep.status === 'partially_settled') && (
                            <button
                              type="button"
                              onClick={() => {
                                setSettlingDeposit(dep);
                                setSettleReturnQty(Math.max(0, dep.pending_return_qty));
                                setSettleAmount(Number(dep.outstanding_deposit) || 0);
                                setSettleDate(getTodayKolkataDate());
                                setSettleNotes('');
                              }}
                              className="px-3 py-1.5 bg-[#FFF1F2] text-[#E31B23] hover:bg-[#E31B23] hover:text-white rounded-lg border border-[#FECDD3] font-bold text-xs transition-all cursor-pointer"
                            >
                              Return / Settle
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : activeTab === 'suppliers' ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setIsAddSupplierModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#E31B23] hover:bg-[#C9151C] text-white text-xs font-black rounded-xl shadow-xs cursor-pointer min-h-[44px]"
            >
              <Plus className="w-4 h-4" /> Add Supplier Manually
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {supplierCompanies.map((sc) => (
              <div key={sc.id} className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-4 rounded-2xl space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="font-black text-sm text-[#171717] dark:text-white">{sc.company_name}</h3>
                  {sc.supplier_code && (
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-[#F1F5F9] dark:bg-[#262626]">
                      {sc.supplier_code}
                    </span>
                  )}
                </div>
                <p className="text-[#525252] dark:text-[#A3A3A3] font-semibold">
                  Contact: {sc.contact_person || '—'} · Phone: {sc.phone || '—'}
                </p>
                {sc.gstin && <p className="font-mono text-[11px] text-[#737373]">GSTIN: {sc.gstin}</p>}
                {sc.address && <p className="text-[11px] text-[#737373]">{sc.address}</p>}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>

      {/* Filter & View Controls (Cohesive Grouped Row) */}
      <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-3.5 rounded-2xl shadow-xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#737373]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice #, supplier..."
              className="w-full pl-10 pr-4 py-2.5 bg-[#F9FAFB] dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl text-xs text-[#171717] dark:text-white placeholder-[#737373] focus:outline-none focus:ring-2 focus:ring-[#E31B23]/20 focus:border-[#E31B23] font-semibold transition-all min-h-[44px]"
            />
          </div>

          <div className="w-full sm:w-48 shrink-0">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="w-full bg-[#F9FAFB] dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] text-xs text-[#171717] dark:text-white px-3.5 py-2.5 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#E31B23]/20 focus:border-[#E31B23] font-bold transition-all min-h-[44px]"
            >
              <option value="all">All Statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="draft">Draft</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>
      </div>

      {/* Purchases Table */}
      {loading ? (
        <div className="saas-card bg-white dark:bg-[#171717] p-12 text-center rounded-2xl border border-[#E5E7EB] dark:border-[#2A2A2A] text-xs font-semibold text-[#737373]">
          Loading supplier invoices & intake ledger...
        </div>
      ) : loadError ? (
        <div className="saas-card bg-white dark:bg-[#171717] p-8 text-center rounded-2xl border border-red-200 dark:border-red-900/50 space-y-3">
          <AlertTriangle className="w-10 h-10 text-red-500 mx-auto" />
          <p className="font-bold text-red-600 dark:text-red-400 text-sm">Failed to load supplier records</p>
          <p className="text-xs text-[#737373] max-w-md mx-auto">{loadError}</p>
          <button
            onClick={loadData}
            className="px-4 py-2 bg-[#E31B23] text-white text-xs font-bold rounded-xl hover:bg-[#C9151C] transition-colors min-h-[44px]"
          >
            Retry Loading
          </button>
        </div>
      ) : filteredPurchases.length === 0 ? (
        <div className="saas-card bg-white dark:bg-[#171717] p-12 text-center rounded-2xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-3">
          <Building2 className="w-10 h-10 text-[#737373] mx-auto" />
          <p className="font-black text-[#171717] dark:text-white text-sm">No supplier purchases recorded yet</p>
          <p className="text-xs font-medium text-[#525252] dark:text-[#A3A3A3]">
            Click "Upload Bill (OCR)" or "Manual Entry" to record your first stock purchase.
          </p>
        </div>
      ) : (
        <div className="saas-card bg-white dark:bg-[#171717] rounded-2xl border border-[#E5E7EB] dark:border-[#2A2A2A] shadow-xs overflow-hidden">
          <div className="overflow-x-auto w-full">
            <table className="w-full min-w-[850px] text-left border-collapse text-xs font-semibold">
              <thead>
                <tr className="bg-[#FAFAFA] dark:bg-[#1F1F1F] border-b border-[#E5E7EB] dark:border-[#2A2A2A] font-bold text-[#525252] dark:text-[#A3A3A3] text-xs">
                  <th className="py-3.5 px-4 font-bold">Purchase Code</th>
                  <th className="py-3.5 px-4 font-bold">Supplier / Invoice</th>
                  <th className="py-3.5 px-4 font-bold">Source</th>
                  <th className="py-3.5 px-4 font-bold">Date</th>
                  <th className="py-3.5 px-4 font-bold">Total Amount</th>
                  <th className="py-3.5 px-4 font-bold">Paid</th>
                  <th className="py-3.5 px-4 font-bold">Outstanding</th>
                  <th className="py-3.5 px-4 text-right font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F1F1] dark:divide-[#262626] text-[#171717] dark:text-[#F5F5F5]">
                {filteredPurchases.map((p) => {
                  const isManual = p.purchase_source === 'manual' || (!p.purchase_source && !p.bill_storage_path);
                  return (
                    <tr key={p.id} className="hover:bg-[#FAFAFA] dark:hover:bg-[#1F1F1F] transition-colors">
                      <td className="py-3.5 px-4 font-mono font-black text-[#E31B23]">{p.purchase_code}</td>
                      <td className="py-3.5 px-4">
                        <span className="font-bold text-[#171717] dark:text-white block">{p.supplier_name}</span>
                        <span className="text-xs font-mono text-[#737373] dark:text-[#A3A3A3]">Invoice #{p.invoice_number}</span>
                      </td>
                      <td className="py-3.5 px-4">
                        {isManual ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-[#F3F4F6] dark:bg-[#262626] text-[#4B5563] dark:text-[#9CA3AF] border border-[#E5E7EB] dark:border-[#374151]">
                            MANUAL
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-[#EFF6FF] dark:bg-blue-950/40 text-[#2563EB] dark:text-blue-400 border border-blue-200/60">
                            OCR UPLOAD
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-medium">{p.invoice_date}</td>
                      <td className="py-3.5 px-4 font-black text-[#171717] dark:text-white">₹{p.total_amount.toLocaleString('en-IN')}</td>
                      <td className="py-3.5 px-4 font-bold text-[#16A34A] dark:text-emerald-400">₹{p.amount_paid.toLocaleString('en-IN')}</td>
                      <td className="py-3.5 px-4 font-bold text-[#D97706] dark:text-amber-400">₹{p.outstanding_amount.toLocaleString('en-IN')}</td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => openEditModal(p)}
                            className="p-2 text-[#525252] dark:text-[#A3A3A3] hover:text-[#E31B23] dark:hover:text-white hover:bg-[#F3F4F6] dark:hover:bg-[#262626] rounded-lg transition-all min-w-[36px] min-h-[36px] flex items-center justify-center"
                            title="Edit Purchase"
                            aria-label="Edit Purchase"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => openDeleteModal(p)}
                            className="p-2 text-[#737373] hover:text-[#DC2626] hover:bg-[#FFF1F2] dark:hover:bg-rose-950/40 rounded-lg transition-all min-w-[36px] min-h-[36px] flex items-center justify-center"
                            title="Delete Purchase"
                            aria-label="Delete Purchase"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          {p.outstanding_amount > 0 && p.status !== 'cancelled' && (
                            <button
                              onClick={() => {
                                setSelectedPurchase(p);
                                setPaymentAmount(p.outstanding_amount);
                                setIsPaymentModalOpen(true);
                              }}
                              className="px-3 py-1.5 bg-[#FFF1F2] dark:bg-rose-950/30 text-[#C9151C] dark:text-red-400 hover:bg-[#E31B23] hover:text-white rounded-lg border border-[#FECDD3] dark:border-red-900/40 font-bold text-xs transition-all shrink-0 ml-1 min-h-[36px]"
                            >
                              Record Payment
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      {/* Unified Supplier Purchase Modal: Upload Bill (OCR) & Manual Entry */}
      {isPurchaseModalOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto backdrop-enter">
            <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-2xl modal-enter my-auto">
            {/* Modal Header with Mode Switcher */}
            <div className="flex items-center justify-between border-b border-[#F1F1F1] dark:border-[#262626] pb-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#FFF1F2] dark:bg-rose-950/40 text-[#E31B23] flex items-center justify-center border border-[#FECDD3] dark:border-red-900/40">
                  {entryMode === 'upload' ? <Upload className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                </div>
                <div>
                  <h2 className="text-base font-black text-[#171717] dark:text-white">
                    {entryMode === 'upload' ? 'Upload Supplier Bill (OCR)' : 'Manual Supplier Purchase Entry'}
                  </h2>
                  <p className="text-xs text-[#737373] dark:text-[#A3A3A3] mt-0.5">
                    {entryMode === 'upload'
                      ? 'Scan bill image/PDF to auto-extract invoice details and line items'
                      : 'Enter supplier stock purchase with authorized buying prices and inventory inflow'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsPurchaseModalOpen(false)}
                className="text-[#737373] hover:text-[#171717] dark:hover:text-white p-1.5 rounded-lg hover:bg-[#F3F4F6] dark:hover:bg-[#262626] transition-colors"
                aria-label="Close Modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mode Switcher Tabs */}
            <div className="flex p-1 bg-[#F3F4F6] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A]">
              <button
                type="button"
                onClick={() => {
                  setEntryMode('upload');
                  setUploadStep('select');
                }}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${
                  entryMode === 'upload'
                    ? 'bg-white dark:bg-[#2A2A2A] text-[#171717] dark:text-white shadow-xs'
                    : 'text-[#737373] hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                Upload Bill (OCR)
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryMode('manual');
                  setUploadStep('review');
                  if (items.length === 0) {
                    setItems([createDefaultLineItem(cylinderTypes)]);
                  }
                }}
                className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${
                  entryMode === 'manual'
                    ? 'bg-white dark:bg-[#2A2A2A] text-[#171717] dark:text-white shadow-xs'
                    : 'text-[#737373] hover:text-[#171717] dark:hover:text-white'
                }`}
              >
                Manual Line-Item Entry
              </button>
            </div>

            {/* Upload Step 1: Select File */}
            {entryMode === 'upload' && uploadStep === 'select' && (
              <div className="space-y-4">
                {extractError && (
                  <div className="p-3 bg-[#FFF1F2] dark:bg-rose-950/30 border border-[#FECDD3] dark:border-rose-900/50 text-[#DC2626] dark:text-rose-400 font-bold rounded-xl flex items-center gap-2 text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{extractError}</span>
                  </div>
                )}

                <div className="border-2 border-dashed border-[#D6D6D6] dark:border-[#3A3A3A] bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-2xl p-8 text-center space-y-3">
                  <FileCheck className="w-12 h-12 text-[#E31B23] mx-auto" />
                  <div>
                    <p className="text-sm font-bold text-[#171717] dark:text-white">Upload Supplier Bill Image or PDF</p>
                    <p className="text-xs text-[#737373] dark:text-[#A3A3A3] mt-0.5">Supports JPG, PNG, and PDF format invoices</p>
                  </div>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        handleFileSelected(e.target.files[0]);
                      }
                    }}
                    className="hidden"
                    id="supplier-bill-upload-input"
                  />
                  <label
                    htmlFor="supplier-bill-upload-input"
                    className="inline-flex items-center gap-2 bg-[#E31B23] hover:bg-[#C9151C] text-white font-bold text-xs px-5 py-2.5 rounded-xl cursor-pointer shadow-[0_4px_14px_rgba(227,27,35,0.16)] min-h-[44px]"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Select Invoice File</span>
                  </label>
                </div>
              </div>
            )}

            {/* Upload Step 2: Analyzing */}
            {entryMode === 'upload' && uploadStep === 'analyzing' && (
              <div className="py-12 text-center space-y-3">
                <RefreshCw className="w-10 h-10 text-[#E31B23] animate-spin mx-auto" />
                <p className="text-sm font-bold text-[#171717] dark:text-white">Extracting invoice details via OCR...</p>
                <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">Analyzing cylinder sizes (4 kg, 12 kg, 17 kg, 21 kg), quantities, and tax</p>
              </div>
            )}

            {/* Common Form: Review / Manual Entry Form */}
            {uploadStep === 'review' && (
              <form onSubmit={handleConfirmSupplierPurchase} className="space-y-4 text-xs font-semibold">
                {/* Document Type Detection & Confidence Header Banner (For OCR Upload Mode) */}
                {entryMode === 'upload' && extractedData && (
                  <div className="p-4 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-2xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-black uppercase tracking-wider ${
                            extractedData.document_type === 'supplier_tax_invoice'
                              ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 border border-blue-200 dark:border-blue-900'
                              : extractedData.document_type === 'supplier_dc_memo'
                              ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 border border-purple-200 dark:border-purple-900'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200 dark:border-amber-900'
                          }`}
                        >
                          {extractedData.document_type_label}
                        </span>
                        <span className="text-[11px] font-bold text-[#737373]">
                          {Math.round(extractedData.document_type_confidence * 100)}% detection confidence
                        </span>
                      </div>

                      {/* Confidence Score Badge */}
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md ${
                          extractedData.overall_level === 'HIGH'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200'
                            : extractedData.overall_level === 'MEDIUM'
                            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200'
                            : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400 border border-red-200'
                        }`}
                      >
                        Confidence: {extractedData.overall_level} ({Math.round(extractedData.overall_confidence * 100)}%)
                      </span>
                    </div>

                    {extractedData.document_type === 'unknown' ? (
                      <p className="text-xs text-amber-700 dark:text-amber-400 font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>Document type could not be confidently identified. Please review and fill required fields manually.</span>
                      </p>
                    ) : (
                      <p className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">
                        {extractedData.message || 'Please review and adjust extracted fields below before confirming.'}
                      </p>
                    )}
                  </div>
                )}

                {duplicateWarning && (
                  <div className="p-3 bg-[#FFF1F2] dark:bg-rose-950/30 border border-[#FECDD3] dark:border-rose-900/50 text-[#DC2626] dark:text-rose-400 font-bold rounded-xl flex items-center gap-2 text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{duplicateWarning}</span>
                  </div>
                )}

                {/* Section 1: Supplier Company Selection */}
                <div className="p-3.5 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#171717] dark:text-white flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-[#E31B23]" />
                      <span>Supplier Company</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsAddingNewSupplier(!isAddingNewSupplier)}
                      className="text-xs font-bold text-[#E31B23] hover:underline flex items-center gap-1"
                    >
                      {isAddingNewSupplier ? 'Select Existing Company' : '+ Add Supplier Company'}
                    </button>
                  </div>

                  {isAddingNewSupplier ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-xs font-bold text-[#737373] dark:text-[#A3A3A3] mb-1">Company Name</label>
                        <input
                          type="text"
                          required
                          value={supplierName}
                          onChange={(e) => setSupplierName(e.target.value)}
                          placeholder="Enter supplier / distributor name"
                          className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-lg font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#737373] dark:text-[#A3A3A3] mb-1">Contact Person</label>
                        <input
                          type="text"
                          value={newSupplierContact}
                          onChange={(e) => setNewSupplierContact(e.target.value)}
                          placeholder="e.g. Logistics Executive"
                          className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-lg font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#737373] dark:text-[#A3A3A3] mb-1">Phone Number</label>
                        <input
                          type="text"
                          value={newSupplierPhone}
                          onChange={(e) => setNewSupplierPhone(e.target.value)}
                          placeholder="e.g. +91 9876500000"
                          className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-lg font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-[#737373] dark:text-[#A3A3A3] mb-1">GSTIN Number</label>
                        <input
                          type="text"
                          value={newSupplierGstin}
                          onChange={(e) => setNewSupplierGstin(e.target.value)}
                          placeholder="e.g. 33AAAAA0000A1Z5"
                          className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-lg font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                        />
                      </div>
                    </div>
                  ) : (
                    <select
                      value={selectedCompanyId || supplierName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedCompanyId(val);
                        const matched = supplierCompanies.find((c) => c.id === val || c.company_name === val);
                        if (matched) {
                          setSupplierName(matched.company_name);
                        } else {
                          setSupplierName(val);
                        }
                      }}
                      className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                    >
                      {supplierCompanies.map((comp) => (
                        <option key={comp.id} value={comp.id}>
                          {comp.company_name} {comp.gstin ? `(${comp.gstin})` : ''}
                        </option>
                      ))}
                      {!supplierCompanies.some((c) => c.id === selectedCompanyId || c.company_name === supplierName) && (
                        <option value={supplierName}>{supplierName}</option>
                      )}
                    </select>
                  )}
                </div>

                {/* Section 2: Invoice Details */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                      Invoice / Bill Number {entryMode === 'manual' ? '(Optional)' : '*'}
                    </label>
                    <input
                      type="text"
                      value={invoiceNumber}
                      onChange={(e) => setInvoiceNumber(e.target.value)}
                      placeholder="e.g. SUP-2026-0042"
                      className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                      Purchase Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={invoiceDate}
                      onChange={(e) => setInvoiceDate(e.target.value)}
                      className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                    />
                  </div>
                </div>

                {/* Section 3: Cylinder Line Items */}
                <div className="space-y-2.5 pt-2 border-t border-[#F1F1F1] dark:border-[#262626]">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-[#171717] dark:text-white block">
                        Cylinder Stock Line Items (Buying Acquisition Cost)
                      </span>
                      <span className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                        Select cylinder type to auto-fill authorized buying rate, or override price.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddLineItem}
                      className="px-3 py-1.5 bg-[#FFF1F2] dark:bg-rose-950/40 text-[#E31B23] hover:bg-[#E31B23] hover:text-white rounded-lg border border-[#FECDD3] dark:border-red-900/40 font-bold text-xs transition-all flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Cylinder Line</span>
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {items.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-3 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-2.5"
                      >
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                          <div className="flex-1 min-w-[140px]">
                            <label className="block text-[11px] font-bold text-[#737373] dark:text-[#A3A3A3] mb-0.5">Cylinder Type</label>
                            <select
                              value={item.cylinder_type_id || (cylinderTypes[0]?.id ?? '')}
                              onChange={(e) => handleCylinderTypeSelect(idx, e.target.value)}
                              className="w-full p-2 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-lg font-bold text-xs text-[#171717] dark:text-white focus:outline-none"
                            >
                              {cylinderTypes.map((ct) => (
                                <option key={ct.id} value={ct.id}>
                                  {ct.name} (₹{getBuyingPriceForCylinder(ct)})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="w-20">
                            <label className="block text-[11px] font-bold text-[#737373] dark:text-[#A3A3A3] mb-0.5 text-center">Full Qty</label>
                            <input
                              type="number"
                              min="1"
                              value={item.quantity}
                              onChange={(e) => handleUpdateItem(idx, 'quantity', parseInt(e.target.value, 10) || 1)}
                              className="w-full p-2 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-lg text-center font-bold text-xs text-[#171717] dark:text-white focus:outline-none"
                            />
                          </div>

                          <div className="w-28">
                            <label className="block text-[11px] font-bold text-[#737373] dark:text-[#A3A3A3] mb-0.5">Rate (₹)</label>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={item.unit_price}
                              onChange={(e) => handleUpdateItem(idx, 'unit_price', parseFloat(e.target.value) || 0)}
                              className="w-full p-2 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-lg text-center font-bold text-xs text-[#171717] dark:text-white focus:outline-none"
                            />
                          </div>

                          <div className="w-24 text-right pr-1">
                            <label className="block text-[11px] font-bold text-[#737373] dark:text-[#A3A3A3] mb-0.5">Gas Total</label>
                            <span className="font-black text-xs text-[#171717] dark:text-white block py-2">
                              ₹{(item.quantity * item.unit_price).toLocaleString('en-IN')}
                            </span>
                          </div>

                          {items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveLineItem(idx)}
                              className="p-2 text-[#9CA3AF] hover:text-[#DC2626] rounded-lg mt-4"
                              title="Remove line"
                              aria-label="Remove cylinder line"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        {/* Empty Cylinders & Deposit Tracking per Line Item */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[#E5E7EB]/70 dark:border-[#2E2E2E]">
                          <div>
                            <label className="block text-[10px] font-bold text-[#737373] mb-0.5">Empty Returned</label>
                            <input
                              type="number"
                              min="0"
                              max={item.quantity}
                              value={item.empty_returned_qty}
                              onChange={(e) => handleUpdateItem(idx, 'empty_returned_qty', parseInt(e.target.value, 10) || 0)}
                              className="w-full p-1.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-lg text-center font-bold text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-[#737373] mb-0.5">Unreturned (Pending)</label>
                            <input
                              type="number"
                              min="0"
                              max={Math.max(0, item.quantity - item.empty_returned_qty)}
                              value={item.empty_unreturned_qty}
                              onChange={(e) => handleUpdateItem(idx, 'empty_unreturned_qty', parseInt(e.target.value, 10) || 0)}
                              className="w-full p-1.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-lg text-center font-bold text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-[#737373] mb-0.5">Deposit / Cyl (₹)</label>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={item.deposit_per_cylinder}
                              onChange={(e) => handleUpdateItem(idx, 'deposit_per_cylinder', parseFloat(e.target.value) || 0)}
                              className="w-full p-1.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-lg text-center font-bold text-xs"
                            />
                          </div>
                          <div className="text-right pr-1">
                            <label className="block text-[10px] font-bold text-[#2563EB] mb-0.5">Line Deposit</label>
                            <span className="font-black text-xs text-[#2563EB] block py-1.5">
                              ₹{(item.empty_unreturned_qty * item.deposit_per_cylinder).toLocaleString('en-IN')}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Section 4: Taxes, Additional Charges, Discount, Payment & Attachment */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                  <div>
                    <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                      GST / Taxes (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={taxAmount}
                      onChange={(e) => setTaxAmount(parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                      Additional Charges (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={additionalCharges}
                      onChange={(e) => setAdditionalCharges(parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                      Discount (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={discountAmount}
                      onChange={(e) => setDiscountAmount(parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                      Amount Paid Upfront (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max={totalAmount}
                      step="any"
                      value={amountPaid}
                      onChange={(e) => setAmountPaid(parseFloat(e.target.value) || 0)}
                      className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                      Payment Method
                    </label>
                    <select
                      value={initialPaymentMethod}
                      onChange={(e) => setInitialPaymentMethod(e.target.value as any)}
                      className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none"
                    >
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="upi">UPI</option>
                      <option value="cash">Cash</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                      Invoice Attachment (Optional)
                    </label>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,application/pdf"
                      onChange={(e) => {
                        if (e.target.files?.[0]) setSelectedFile(e.target.files[0]);
                      }}
                      className="w-full p-2 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl text-[11px]"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                      Notes / Remarks (Optional)
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g. Delivery vehicle, cylinder batch reference..."
                      className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none"
                    />
                  </div>
                </div>

                {/* Section 5: Financial Summary */}
                <div className="p-3.5 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-1.5 text-xs font-bold">
                  <div className="flex justify-between text-[#737373] dark:text-[#A3A3A3]">
                    <span>Gas Subtotal:</span>
                    <span className="font-bold text-[#171717] dark:text-white">₹{subtotal.toLocaleString('en-IN')}</span>
                  </div>
                  {Number(taxAmount) > 0 && (
                    <div className="flex justify-between text-[#737373] dark:text-[#A3A3A3]">
                      <span>GST / Taxes:</span>
                      <span className="font-bold text-[#171717] dark:text-white">+₹{Number(taxAmount).toLocaleString('en-IN')}</span>
                    </div>
                  )}
                  {Number(additionalCharges) > 0 && (
                    <div className="flex justify-between text-[#737373] dark:text-[#A3A3A3]">
                      <span>Additional Charges:</span>
                      <span className="font-bold text-[#171717] dark:text-white">+₹{Number(additionalCharges).toLocaleString('en-IN')}</span>
                    </div>
                  )}
                  {Number(discountAmount) > 0 && (
                    <div className="flex justify-between text-[#16A34A]">
                      <span>Discount:</span>
                      <span className="font-bold">-₹{Number(discountAmount).toLocaleString('en-IN')}</span>
                    </div>
                  )}
                  {depositTotal > 0 && (
                    <div className="flex justify-between text-[#2563EB]">
                      <span>Refundable Cylinder Deposit (Asset, not Expense):</span>
                      <span className="font-bold">+₹{depositTotal.toLocaleString('en-IN')}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#171717] dark:text-white text-sm pt-1 border-t border-[#E5E7EB] dark:border-[#2A2A2A]">
                    <span>Total Purchase Payable:</span>
                    <span className="text-[#E31B23] font-black">₹{totalAmount.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-[11px] text-[#737373]">
                    <span>
                      Status:{' '}
                      {Math.max(0, totalAmount - Number(amountPaid || 0)) === 0
                        ? 'PAID'
                        : Number(amountPaid || 0) > 0
                        ? 'PARTIAL'
                        : 'PENDING'}
                    </span>
                    <span>
                      Outstanding Balance: ₹{Math.max(0, totalAmount - Number(amountPaid || 0)).toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex justify-end gap-2 pt-2 border-t border-[#F1F1F1] dark:border-[#262626]">
                  {entryMode === 'upload' && (
                    <button
                      type="button"
                      onClick={() => setUploadStep('select')}
                      className="px-4 py-2.5 bg-white dark:bg-[#1F1F1F] hover:bg-[#F8FAFC] dark:hover:bg-[#262626] border border-[#E5E7EB] dark:border-[#2A2A2A] text-[#525252] dark:text-[#D4D4D4] rounded-xl font-bold text-xs min-h-[44px]"
                    >
                      Back
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsPurchaseModalOpen(false)}
                    className="px-4 py-2.5 bg-white dark:bg-[#1F1F1F] hover:bg-[#F8FAFC] dark:hover:bg-[#262626] border border-[#E5E7EB] dark:border-[#2A2A2A] text-[#525252] dark:text-[#D4D4D4] rounded-xl font-bold text-xs min-h-[44px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2.5 bg-[#E31B23] hover:bg-[#C9151C] text-white rounded-xl font-black text-xs shadow-[0_4px_14px_rgba(227,27,35,0.16)] flex items-center gap-1.5 min-h-[44px] transition-all disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{submitting ? 'Saving Stock...' : 'Confirm Stock Intake'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </ModalPortal>
      )}

      {/* Add Supplier Payment Modal */}
      {isPaymentModalOpen && selectedPurchase && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto backdrop-enter">
            <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl modal-enter my-auto">
            <div className="flex items-center justify-between border-b border-[#F1F1F1] dark:border-[#262626] pb-3">
              <h2 className="text-base font-black text-[#171717] dark:text-white">Record Supplier Payment</h2>
              <button
                onClick={() => setIsPaymentModalOpen(false)}
                className="text-[#737373] hover:text-[#171717] dark:hover:text-white p-1.5 rounded-lg hover:bg-[#F3F4F6] dark:hover:bg-[#262626]"
                aria-label="Close Payment Modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddPaymentSubmit} className="space-y-3 text-xs font-semibold">
              <div className="p-3 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-1">
                <span className="text-[#737373] dark:text-[#A3A3A3] block text-xs">Invoice #{selectedPurchase.invoice_number} ({selectedPurchase.supplier_name})</span>
                <span className="font-black text-[#171717] dark:text-white text-sm">
                  Outstanding: ₹{selectedPurchase.outstanding_amount.toLocaleString('en-IN')}
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                  Payment Amount (₹)
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  max={selectedPurchase.outstanding_amount}
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(parseFloat(e.target.value) || 0)}
                  className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                  Payment Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as any)}
                  className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                >
                  <option value="bank_transfer">Bank Transfer (NEFT/RTGS)</option>
                  <option value="upi">UPI / GPay</option>
                  <option value="cash">Cash</option>
                  <option value="other">Cheque / Other</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                  Payment Date
                </label>
                <input
                  type="date"
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="e.g. UTR #1234567890"
                  className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#F1F1F1] dark:border-[#262626]">
                <button
                  type="button"
                  onClick={() => setIsPaymentModalOpen(false)}
                  className="px-4 py-2.5 bg-white dark:bg-[#1F1F1F] hover:bg-[#F8FAFC] dark:hover:bg-[#262626] border border-[#E5E7EB] dark:border-[#2A2A2A] text-[#525252] dark:text-[#D4D4D4] rounded-xl font-bold text-xs min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 bg-[#E31B23] hover:bg-[#C9151C] text-white rounded-xl font-black text-xs shadow-[0_4px_14px_rgba(227,27,35,0.16)] min-h-[44px] transition-all disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </ModalPortal>
      )}

      {/* Edit Supplier Purchase Modal */}
      {isEditModalOpen && editingPurchase && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto backdrop-enter">
            <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-2xl modal-enter my-auto">
            <div className="flex items-center justify-between border-b border-[#F1F1F1] dark:border-[#262626] pb-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#FFF1F2] dark:bg-rose-950/40 text-[#E31B23] flex items-center justify-center border border-[#FECDD3] dark:border-red-900/40">
                  <Pencil className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-black text-[#171717] dark:text-white">Edit Supplier Purchase</h2>
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-[#FFF1F2] dark:bg-rose-950/40 text-[#E31B23] dark:text-red-400 border border-[#FECDD3] dark:border-red-900/40">
                      {editingPurchase.purchase_code}
                    </span>
                  </div>
                  <p className="text-xs text-[#737373] dark:text-[#A3A3A3] mt-0.5">
                    Modify supplier details, invoice metadata, cylinder line items, or buying rates
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setIsEditModalOpen(false);
                  setEditingPurchase(null);
                }}
                className="text-[#737373] hover:text-[#171717] dark:hover:text-white p-1.5 rounded-lg hover:bg-[#F3F4F6] dark:hover:bg-[#262626]"
                aria-label="Close Edit Modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Readonly info / Existing payments badge */}
            {editingPurchase.amount_paid > 0 && (
              <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-xl flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="text-amber-800 dark:text-amber-300 font-semibold">
                    Payments recorded: <strong className="font-black text-[#171717] dark:text-white">₹{editingPurchase.amount_paid.toLocaleString('en-IN')}</strong>
                  </span>
                </div>
                <span className="text-xs font-bold text-amber-700 dark:text-amber-400">
                  Total cannot be reduced below ₹{editingPurchase.amount_paid.toLocaleString('en-IN')}
                </span>
              </div>
            )}

            <form onSubmit={handleEditSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                    Supplier Company
                  </label>
                  <select
                    value={editCompanyId}
                    onChange={(e) => {
                      setEditCompanyId(e.target.value);
                      const matched = supplierCompanies.find((c) => c.id === e.target.value);
                      if (matched) setEditSupplierName(matched.company_name);
                    }}
                    className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                  >
                    {supplierCompanies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.company_name} ({c.gstin || 'No GSTIN'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                    Invoice Number
                  </label>
                  <input
                    type="text"
                    required
                    value={editInvoiceNumber}
                    onChange={(e) => setEditInvoiceNumber(e.target.value)}
                    className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                    Invoice Date
                  </label>
                  <input
                    type="date"
                    required
                    value={editInvoiceDate}
                    onChange={(e) => setEditInvoiceDate(e.target.value)}
                    className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                    Tax / GST Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={editTaxAmount}
                    onChange={(e) => setEditTaxAmount(e.target.value === '' ? '' : Math.max(0, parseFloat(e.target.value) || 0))}
                    className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                  />
                </div>
              </div>

              {/* Line Items Section */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4]">
                    Cylinder Line Items & Buying Rates
                  </label>
                  <button
                    type="button"
                    onClick={handleEditAddLineItem}
                    className="flex items-center gap-1 text-[#E31B23] hover:text-[#C9151C] font-bold text-xs transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Cylinder Type</span>
                  </button>
                </div>

                <div className="space-y-2 border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl p-3 bg-[#FAFAFA] dark:bg-[#1F1F1F]">
                  {editItems.map((item, index) => (
                    <div key={index} className="grid grid-cols-12 gap-2 items-center text-xs">
                      <div className="col-span-12 sm:col-span-4">
                        <select
                          value={item.cylinder_type_id}
                          onChange={(e) => handleEditCylinderTypeSelect(index, e.target.value)}
                          className="w-full p-2 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-lg font-bold text-xs text-[#171717] dark:text-white focus:outline-none"
                        >
                          {cylinderTypes.map((ct) => (
                            <option key={ct.id} value={ct.id}>
                              {ct.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="col-span-4 sm:col-span-3">
                        <div className="flex items-center gap-1 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-lg px-2">
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) => handleEditUpdateItem(index, 'quantity', Math.max(1, parseInt(e.target.value) || 0))}
                            className="w-full py-2 bg-transparent font-bold text-xs text-[#171717] dark:text-white focus:outline-none text-right"
                          />
                          <span className="text-xs font-medium text-[#737373]">qty</span>
                        </div>
                      </div>

                      <div className="col-span-4 sm:col-span-3">
                        <div className="flex items-center gap-1 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-lg px-2">
                          <span className="text-xs font-bold text-[#737373]">₹</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={item.unit_price}
                            onChange={(e) => handleEditUpdateItem(index, 'unit_price', Math.max(0, parseFloat(e.target.value) || 0))}
                            className="w-full py-2 bg-transparent font-bold text-xs text-[#171717] dark:text-white focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="col-span-3 sm:col-span-1 text-right font-bold text-xs text-[#171717] dark:text-white">
                        ₹{(item.total_price || 0).toLocaleString('en-IN')}
                      </div>

                      <div className="col-span-1 text-right">
                        {editItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleEditRemoveLineItem(index)}
                            className="text-[#737373] hover:text-[#DC2626] p-1.5 rounded-lg transition-colors"
                            title="Remove line item"
                            aria-label="Remove line item"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Total Summary Footer */}
              <div className="p-3 bg-[#F3F4F6] dark:bg-[#262626] rounded-xl flex items-center justify-between text-xs font-bold">
                <div>
                  <span className="text-[#737373] dark:text-[#A3A3A3] block text-xs font-bold">Subtotal</span>
                  <span className="font-bold text-[#171717] dark:text-white">
                    ₹{editItems.reduce((sum, it) => sum + (it.total_price || 0), 0).toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-[#737373] dark:text-[#A3A3A3] block text-xs font-bold">Tax</span>
                  <span className="font-bold text-[#171717] dark:text-white">
                    ₹{Number(editTaxAmount || 0).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[#737373] dark:text-[#A3A3A3] block text-xs font-bold">Updated Total</span>
                  <span className="text-sm font-black text-[#E31B23]">
                    ₹{(editItems.reduce((sum, it) => sum + (it.total_price || 0), 0) + Number(editTaxAmount || 0)).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#171717] dark:text-[#D4D4D4] mb-1">
                  Notes / Remarks
                </label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="e.g. Price adjustment, delivery slip reference..."
                  className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-medium text-xs text-[#171717] dark:text-white focus:outline-none focus:border-[#E31B23]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#F1F1F1] dark:border-[#262626]">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditModalOpen(false);
                    setEditingPurchase(null);
                  }}
                  className="px-4 py-2.5 bg-white dark:bg-[#1F1F1F] hover:bg-[#F8FAFC] dark:hover:bg-[#262626] border border-[#E5E7EB] dark:border-[#2A2A2A] text-[#525252] dark:text-[#D4D4D4] rounded-xl font-bold text-xs min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 bg-[#E31B23] hover:bg-[#C9151C] text-white rounded-xl font-black text-xs shadow-[0_4px_14px_rgba(227,27,35,0.16)] transition-all min-h-[44px] disabled:opacity-50"
                >
                  {submitting ? 'Saving Changes...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </ModalPortal>
      )}

      {/* Delete / Void Supplier Purchase Modal */}
      {isDeleteModalOpen && deletingPurchase && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto backdrop-enter">
            <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl modal-enter my-auto">
            <div className="flex items-center justify-between border-b border-[#F1F1F1] dark:border-[#262626] pb-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#FFF1F2] dark:bg-rose-950/40 text-[#DC2626] flex items-center justify-center border border-[#FECDD3] dark:border-red-900/40">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-black text-[#171717] dark:text-white">Delete Supplier Purchase?</h2>
                  <span className="font-mono text-xs font-bold text-[#E31B23]">{deletingPurchase.purchase_code}</span>
                </div>
              </div>
              <button
                onClick={() => {
                  setIsDeleteModalOpen(false);
                  setDeletingPurchase(null);
                }}
                className="text-[#737373] hover:text-[#171717] dark:hover:text-white p-1.5 rounded-lg hover:bg-[#F3F4F6] dark:hover:bg-[#262626]"
                aria-label="Close Delete Modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Financial Details Summary Card */}
            <div className="p-4 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#737373] dark:text-[#A3A3A3]">Supplier:</span>
                <span className="font-bold text-[#171717] dark:text-white">{deletingPurchase.supplier_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#737373] dark:text-[#A3A3A3]">Invoice Number:</span>
                <span className="font-mono font-bold text-[#171717] dark:text-white">#{deletingPurchase.invoice_number} ({deletingPurchase.invoice_date})</span>
              </div>
              <div className="flex justify-between border-t border-[#F1F1F1] dark:border-[#262626] pt-2">
                <span className="text-[#737373] dark:text-[#A3A3A3]">Total Purchase:</span>
                <span className="font-black text-[#171717] dark:text-white">₹{deletingPurchase.total_amount.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#737373] dark:text-[#A3A3A3]">Amount Paid:</span>
                <span className="font-bold text-[#16A34A] dark:text-emerald-400">₹{deletingPurchase.amount_paid.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#737373] dark:text-[#A3A3A3]">Outstanding:</span>
                <span className="font-bold text-[#D97706] dark:text-amber-400">₹{deletingPurchase.outstanding_amount.toLocaleString('en-IN')}</span>
              </div>
              <div className="border-t border-[#F1F1F1] dark:border-[#262626] pt-2">
                <span className="text-[#737373] dark:text-[#A3A3A3] block mb-1 font-bold">Cylinder Stock Inflow to Reverse:</span>
                <div className="flex flex-wrap gap-1.5">
                  {deletingPurchase.items && deletingPurchase.items.length > 0 ? (
                    deletingPurchase.items.map((it, idx) => {
                      const ct = cylinderTypes.find((c) => c.id === it.cylinder_type_id);
                      return (
                        <span key={idx} className="px-2 py-0.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-md font-mono font-bold text-xs text-[#171717] dark:text-white">
                          {it.quantity} × {ct?.name || 'Cylinder'}
                        </span>
                      );
                    })
                  ) : (
                    <span className="text-xs text-[#737373] dark:text-[#A3A3A3]">No line items recorded</span>
                  )}
                </div>
              </div>
            </div>

            {/* Safety Validation Message */}
            {deletingPurchase.amount_paid > 0 ? (
              <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-xl space-y-2 text-xs">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <p className="text-amber-800 dark:text-amber-300 font-semibold leading-relaxed">
                    This purchase has <strong>₹{deletingPurchase.amount_paid.toLocaleString('en-IN')}</strong> in supplier payments linked to it and cannot be permanently deleted.
                  </p>
                </div>
                <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                  You can <strong>Void / Cancel</strong> it instead to exclude it from stock intake while preserving the payment audit trail.
                </p>
              </div>
            ) : (
              <div className="p-3 bg-[#FFF1F2] dark:bg-rose-950/30 border border-[#FECDD3] dark:border-rose-900/50 rounded-xl text-xs text-[#DC2626] dark:text-rose-400 leading-relaxed font-semibold">
                Are you sure you want to permanently delete this supplier purchase? This will atomically reverse the cylinder stock inflow and remove the record.
              </div>
            )}

            {/* Modal Actions */}
            <div className="flex justify-end gap-2 pt-2 border-t border-[#F1F1F1] dark:border-[#262626]">
              <button
                type="button"
                onClick={() => {
                  setIsDeleteModalOpen(false);
                  setDeletingPurchase(null);
                }}
                className="px-4 py-2.5 bg-white dark:bg-[#1F1F1F] hover:bg-[#F8FAFC] dark:hover:bg-[#262626] border border-[#E5E7EB] dark:border-[#2A2A2A] text-[#525252] dark:text-[#D4D4D4] rounded-xl font-bold text-xs min-h-[44px]"
              >
                Cancel
              </button>
              {deletingPurchase.amount_paid > 0 ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleCancelConfirm}
                  className="px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-black text-xs transition-all disabled:opacity-50 flex items-center gap-1.5 min-h-[44px]"
                >
                  <Ban className="w-4 h-4" />
                  <span>{submitting ? 'Cancelling...' : 'Void / Cancel Purchase'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleDeleteConfirm}
                  className="px-5 py-2.5 bg-[#DC2626] hover:bg-[#B91C1C] text-white rounded-xl font-black text-xs shadow-[0_4px_14px_rgba(220,38,38,0.2)] transition-all disabled:opacity-50 flex items-center gap-1.5 min-h-[44px]"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{submitting ? 'Deleting...' : 'Yes, Delete Purchase'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </ModalPortal>
      )}

      {/* Supplier Empty Cylinder Return & Deposit Settlement Modal */}
      {settlingDeposit && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto backdrop-enter">
            <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl modal-enter my-auto">
              <div className="flex items-center justify-between border-b border-[#F1F1F1] dark:border-[#262626] pb-3">
                <h2 className="text-base font-black text-[#171717] dark:text-white">Record Empty Return &amp; Deposit Settlement</h2>
                <button onClick={() => setSettlingDeposit(null)} className="p-1.5 text-[#737373]"><X className="w-5 h-5" /></button>
              </div>
              <form onSubmit={handleSettleDepositSubmit} className="space-y-3 text-xs font-semibold">
                <div className="p-3 bg-[#FAFAFA] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-1">
                  <p className="font-black text-[#171717] dark:text-white">{settlingDeposit.supplier_name} · {settlingDeposit.cylinder_type?.name}</p>
                  <p className="text-[#737373]">Pending Empty Returns: {settlingDeposit.pending_return_qty} · Outstanding Deposit: ₹{Number(settlingDeposit.outstanding_deposit).toLocaleString('en-IN')}</p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold mb-1">Empty Cylinders Returned</label>
                    <input type="number" min="0" max={settlingDeposit.pending_return_qty} required value={settleReturnQty} onChange={(e) => setSettleReturnQty(parseInt(e.target.value, 10) || 0)} className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold" />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Settlement Date</label>
                    <input type="date" required value={settleDate} onChange={(e) => setSettleDate(e.target.value)} className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold mb-1">Settlement Type</label>
                    <select value={settleType} onChange={(e) => setSettleType(e.target.value as any)} className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold">
                      <option value="bank_refund">Bank Refund</option>
                      <option value="cash_refund">Cash Refund</option>
                      <option value="adjusted_against_purchase">Adjusted in Purchase</option>
                      <option value="empty_returned_only">Empty Returned Only</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Refund / Adj. Amount (₹)</label>
                    <input type="number" min="0" max={settlingDeposit.outstanding_deposit} step="any" disabled={settleType === 'empty_returned_only'} value={settleType === 'empty_returned_only' ? 0 : settleAmount} onChange={(e) => setSettleAmount(parseFloat(e.target.value) || 0)} className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold disabled:opacity-50" />
                  </div>
                </div>
                <div>
                  <label className="block font-bold mb-1">Notes</label>
                  <input type="text" value={settleNotes} onChange={(e) => setSettleNotes(e.target.value)} placeholder="Settlement reference / credit note..." className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl" />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setSettlingDeposit(null)} className="px-4 py-2.5 border border-[#E5E7EB] rounded-xl font-bold">Cancel</button>
                  <button type="submit" disabled={submitting} className="px-5 py-2.5 bg-[#E31B23] text-white rounded-xl font-black disabled:opacity-50">
                    {submitting ? 'Saving...' : 'Confirm Settlement'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Add Standalone Supplier Modal */}
      {isAddSupplierModalOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto backdrop-enter">
            <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl modal-enter my-auto">
              <div className="flex items-center justify-between border-b border-[#F1F1F1] dark:border-[#262626] pb-3">
                <h2 className="text-base font-black text-[#171717] dark:text-white">Add Supplier Manually</h2>
                <button onClick={() => setIsAddSupplierModalOpen(false)} className="p-1.5 text-[#737373]"><X className="w-5 h-5" /></button>
              </div>
              <form onSubmit={handleCreateStandaloneSupplier} className="space-y-3 text-xs font-semibold">
                <div>
                  <label className="block font-bold mb-1">Supplier / Distributor Name *</label>
                  <input type="text" required value={newSupCompanyName} onChange={(e) => setNewSupCompanyName(e.target.value)} placeholder="Enter supplier company name" className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl font-bold" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold mb-1">Contact Person</label>
                    <input type="text" value={newSupContact} onChange={(e) => setNewSupContact(e.target.value)} className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl" />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Phone</label>
                    <input type="text" value={newSupPhone} onChange={(e) => setNewSupPhone(e.target.value)} className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold mb-1">Email</label>
                    <input type="email" value={newSupEmail} onChange={(e) => setNewSupEmail(e.target.value)} className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl" />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">GSTIN</label>
                    <input type="text" value={newSupGstin} onChange={(e) => setNewSupGstin(e.target.value)} className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl" />
                  </div>
                </div>
                <div>
                  <label className="block font-bold mb-1">Address</label>
                  <input type="text" value={newSupAddress} onChange={(e) => setNewSupAddress(e.target.value)} className="w-full p-2.5 bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl" />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setIsAddSupplierModalOpen(false)} className="px-4 py-2.5 border border-[#E5E7EB] rounded-xl font-bold">Cancel</button>
                  <button type="submit" disabled={submitting} className="px-5 py-2.5 bg-[#E31B23] text-white rounded-xl font-black disabled:opacity-50">
                    {submitting ? 'Adding...' : 'Save Supplier'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};


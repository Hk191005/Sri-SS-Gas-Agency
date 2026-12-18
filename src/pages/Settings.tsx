import React, { useState, useEffect } from 'react';
import {
  getAgencySettings,
  updateAgencySettings,
  getInventoryOpeningBalances,
  updateInventoryOpeningBalances,
  getCylinderTypes,
} from '../lib/db';
import type { CylinderType } from '../types/database.types';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  Settings as SettingsIcon,
  Save,
  Building,
  DollarSign,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Moon,
  Sun,
  Laptop,
  ShoppingBag,
  Database,
  Clock,
  KeyRound,
  Eye,
  EyeOff,
  Lock,
  SlidersHorizontal,
} from 'lucide-react';

export const Settings: React.FC = () => {
  const { showSuccess, showError } = useToast();
  const [settingsId, setSettingsId] = useState<string | undefined>(undefined);
  const [cylinderTypes, setCylinderTypes] = useState<CylinderType[]>([]);
  const [agencyName, setAgencyName] = useState('SRI SS GAS AGENCY');
  const [subtitle, setSubtitle] = useState('Gas Agency Management System');
  const [phone, setPhone] = useState('+91 9876543210');
  const [email, setEmail] = useState('contact@srissgas.com');
  const [address, setAddress] = useState('Tiruppur District, Tamil Nadu, India');

  // Selling Prices (Customer Refill)
  const [price4kg, setPrice4kg] = useState<number>(650);
  const [price12kg, setPrice12kg] = useState<number>(1700);
  const [price17kg, setPrice17kg] = useState<number>(2552);
  const [price21kg, setPrice21kg] = useState<number>(3152);
  const [price33kg, setPrice33kg] = useState<number>(4850);

  // Buying Prices (Supplier Acquisition Cost)
  const [buyingPrice4kg, setBuyingPrice4kg] = useState<number>(600);
  const [buyingPrice12kg, setBuyingPrice12kg] = useState<number>(1625);
  const [buyingPrice17kg, setBuyingPrice17kg] = useState<number>(2380);
  const [buyingPrice21kg, setBuyingPrice21kg] = useState<number>(2940);
  const [buyingPrice33kg, setBuyingPrice33kg] = useState<number>(4500);

  // Security Deposits (Held Cylinder Liability)
  const [deposit4kg, setDeposit4kg] = useState<number>(1000);
  const [deposit12kg, setDeposit12kg] = useState<number>(2000);
  const [deposit17kg, setDeposit17kg] = useState<number>(2500);
  const [deposit21kg, setDeposit21kg] = useState<number>(3000);
  const [deposit33kg, setDeposit33kg] = useState<number>(4000);

  // Opening Stock Baseline Inventory (Full Cylinders Available Before Transactions)
  const [openingStock4kg, setOpeningStock4kg] = useState<number>(0);
  const [openingStock12kg, setOpeningStock12kg] = useState<number>(0);
  const [openingStock17kg, setOpeningStock17kg] = useState<number>(0);
  const [openingStock21kg, setOpeningStock21kg] = useState<number>(0);
  const [openingStock33kg, setOpeningStock33kg] = useState<number>(0);

  // Refill Reminder Rules
  const [reminderAutoEnabled, setReminderAutoEnabled] = useState<boolean>(true);
  const [reminderInterval4kg, setReminderInterval4kg] = useState<number>(14);
  const [reminderInterval12kg, setReminderInterval12kg] = useState<number>(30);
  const [reminderInterval17kg, setReminderInterval17kg] = useState<number>(60);
  const [reminderInterval21kg, setReminderInterval21kg] = useState<number>(60);
  const [reminderInterval33kg, setReminderInterval33kg] = useState<number>(60);

  const [reminderLeadDays4kg, setReminderLeadDays4kg] = useState<number>(2);
  const [reminderLeadDays12kg, setReminderLeadDays12kg] = useState<number>(3);
  const [reminderLeadDays17kg, setReminderLeadDays17kg] = useState<number>(5);
  const [reminderLeadDays21kg, setReminderLeadDays21kg] = useState<number>(5);
  const [reminderLeadDays33kg, setReminderLeadDays33kg] = useState<number>(5);

  // Change Password State
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // TOTP MFA State
  const [mfaFactors, setMfaFactors] = useState<Array<{ id: string; friendly_name?: string; status: string }>>([]);
  const [mfaEnrolling, setMfaEnrolling] = useState(false);
  const [mfaEnrollData, setMfaEnrollData] = useState<{ factorId: string; qrCode: string; secret: string } | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState('');
  const [mfaMessage, setMfaMessage] = useState<string | null>(null);
  const [mfaError, setMfaError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const { theme, setTheme } = useTheme();
  const { updatePassword } = useAuth();

  const loadSettings = async () => {
    try {
      const [data, balances, types] = await Promise.all([
        getAgencySettings(),
        getInventoryOpeningBalances().catch(() => []),
        getCylinderTypes().catch(() => []),
      ]);
      setCylinderTypes(types);
      setSettingsId(data.id);
      setAgencyName(data.agency_name || 'SRI SS GAS AGENCY');
      setSubtitle(data.subtitle || 'Gas Agency Management System');
      setPhone(data.phone || '+91 9876543210');
      setEmail(data.email || 'contact@srissgas.com');
      setAddress(data.address || 'Tiruppur District, Tamil Nadu, India');

      // Selling
      setPrice4kg(data.default_price_4kg ?? data.default_price_5kg ?? 650);
      setPrice12kg(data.default_price_12kg ?? 1700);
      setPrice17kg(data.default_price_17kg ?? 2552);
      setPrice21kg(data.default_price_21kg ?? 3152);
      setPrice33kg(data.default_price_33kg ?? 4850);

      // Buying
      setBuyingPrice4kg(data.default_buying_price_4kg ?? 600);
      setBuyingPrice12kg(data.default_buying_price_12kg ?? 1625);
      setBuyingPrice17kg(data.default_buying_price_17kg ?? 2380);
      setBuyingPrice21kg(data.default_buying_price_21kg ?? 2940);
      setBuyingPrice33kg(data.default_buying_price_33kg ?? 4500);

      // Deposits
      setDeposit4kg(data.default_deposit_4kg ?? 1000);
      setDeposit12kg(data.default_deposit_12kg ?? 2000);
      setDeposit17kg(data.default_deposit_17kg ?? 2500);
      setDeposit21kg(data.default_deposit_21kg ?? 3000);
      setDeposit33kg(data.default_deposit_33kg ?? 4000);

      // Authoritative Opening Stock Balances from inventory_opening_balances
      const b4 = balances.find((b) => {
        const t = types.find((ct) => ct.id === b.cylinder_type_id);
        return t ? Math.round(t.weight_kg) === 4 : false;
      });
      const b12 = balances.find((b) => {
        const t = types.find((ct) => ct.id === b.cylinder_type_id);
        return t ? Math.round(t.weight_kg) === 12 : false;
      });
      const b17 = balances.find((b) => {
        const t = types.find((ct) => ct.id === b.cylinder_type_id);
        return t ? Math.round(t.weight_kg) === 17 : false;
      });
      const b21 = balances.find((b) => {
        const t = types.find((ct) => ct.id === b.cylinder_type_id);
        return t ? Math.round(t.weight_kg) === 21 : false;
      });
      const b33 = balances.find((b) => {
        const t = types.find((ct) => ct.id === b.cylinder_type_id);
        return t ? Math.round(t.weight_kg) === 33 : false;
      });

      setOpeningStock4kg(b4 ? b4.opening_full_quantity : 0);
      setOpeningStock12kg(b12 ? b12.opening_full_quantity : 0);
      setOpeningStock17kg(b17 ? b17.opening_full_quantity : 0);
      setOpeningStock21kg(b21 ? b21.opening_full_quantity : 0);
      setOpeningStock33kg(b33 ? b33.opening_full_quantity : 0);

      // Reminders
      setReminderAutoEnabled(data.reminder_auto_enabled ?? true);
      setReminderInterval4kg(data.reminder_interval_4kg ?? 14);
      setReminderInterval12kg(data.reminder_interval_12kg ?? 30);
      setReminderInterval17kg(data.reminder_interval_17kg ?? 60);
      setReminderInterval21kg(data.reminder_interval_21kg ?? 60);
      setReminderInterval33kg(data.reminder_interval_33kg ?? 60);

      setReminderLeadDays4kg(data.reminder_lead_days_4kg ?? 2);
      setReminderLeadDays12kg(data.reminder_lead_days_12kg ?? 3);
      setReminderLeadDays17kg(data.reminder_lead_days_17kg ?? 5);
      setReminderLeadDays21kg(data.reminder_lead_days_21kg ?? 5);
      setReminderLeadDays33kg(data.reminder_lead_days_33kg ?? 5);
    } catch (e: any) {
      console.error('Failed to load agency settings', e);
      setErrorMsg(e.message || 'Failed to load settings from database');
    }
  };

  const refreshMfaFactors = async () => {
    if (!isSupabaseConfigured()) return;
    try {
      const { data } = await supabase.auth.mfa.listFactors();
      setMfaFactors(data?.totp || []);
    } catch {
      // Non-blocking when offline
    }
  };

  useEffect(() => {
    loadSettings();
    refreshMfaFactors();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const allPrices = [
      price4kg,
      price12kg,
      price17kg,
      price21kg,
      price33kg,
      buyingPrice4kg,
      buyingPrice12kg,
      buyingPrice17kg,
      buyingPrice21kg,
      buyingPrice33kg,
      deposit4kg,
      deposit12kg,
      deposit17kg,
      deposit21kg,
      deposit33kg,
    ];

    if (allPrices.some((p) => isNaN(p) || !isFinite(p) || p < 0)) {
      setErrorMsg('All pricing and deposit values must be valid non-negative numbers (₹0 or greater).');
      return;
    }

    const openingStockInputs = [
      { label: '4 kg Domestic Opening Stock', val: openingStock4kg },
      { label: '12 kg Commercial Opening Stock', val: openingStock12kg },
      { label: '17 kg Commercial Opening Stock', val: openingStock17kg },
      { label: '21 kg Industrial Opening Stock', val: openingStock21kg },
      { label: '33 kg Commercial Opening Stock', val: openingStock33kg },
    ];

    for (const item of openingStockInputs) {
      if (isNaN(item.val) || !isFinite(item.val) || item.val < 0 || !Number.isInteger(item.val)) {
        setErrorMsg(`${item.label} must be a valid non-negative whole integer.`);
        return;
      }
      if (item.val > 100000) {
        setErrorMsg(`${item.label} cannot exceed 100,000 units.`);
        return;
      }
    }

    setSaving(true);
    setSuccessMsg('');
    setErrorMsg('');

    try {
      const t4 = cylinderTypes.find((t) => Math.round(t.weight_kg) === 4);
      const t12 = cylinderTypes.find((t) => Math.round(t.weight_kg) === 12);
      const t17 = cylinderTypes.find((t) => Math.round(t.weight_kg) === 17);
      const t21 = cylinderTypes.find((t) => Math.round(t.weight_kg) === 21);
      const t33 = cylinderTypes.find((t) => Math.round(t.weight_kg) === 33);

      const openingPayload: { cylinder_type_id: string; opening_full_quantity: number }[] = [];
      if (t4) openingPayload.push({ cylinder_type_id: t4.id, opening_full_quantity: Number(openingStock4kg) });
      if (t12) openingPayload.push({ cylinder_type_id: t12.id, opening_full_quantity: Number(openingStock12kg) });
      if (t17) openingPayload.push({ cylinder_type_id: t17.id, opening_full_quantity: Number(openingStock17kg) });
      if (t21) openingPayload.push({ cylinder_type_id: t21.id, opening_full_quantity: Number(openingStock21kg) });
      if (t33) openingPayload.push({ cylinder_type_id: t33.id, opening_full_quantity: Number(openingStock33kg) });

      await Promise.all([
        updateAgencySettings({
          id: settingsId,
          agency_name: agencyName.trim(),
          subtitle: subtitle.trim(),
          phone: phone.trim(),
          email: email.trim(),
          address: address.trim(),
          default_price_4kg: Number(price4kg),
          default_price_12kg: Number(price12kg),
          default_price_17kg: Number(price17kg),
          default_price_21kg: Number(price21kg),
          default_price_33kg: Number(price33kg),
          default_buying_price_4kg: Number(buyingPrice4kg),
          default_buying_price_12kg: Number(buyingPrice12kg),
          default_buying_price_17kg: Number(buyingPrice17kg),
          default_buying_price_21kg: Number(buyingPrice21kg),
          default_buying_price_33kg: Number(buyingPrice33kg),
          default_deposit_4kg: Number(deposit4kg),
          default_deposit_12kg: Number(deposit12kg),
          default_deposit_17kg: Number(deposit17kg),
          default_deposit_21kg: Number(deposit21kg),
          default_deposit_33kg: Number(deposit33kg),
          reminder_auto_enabled: reminderAutoEnabled,
          reminder_interval_4kg: Number(reminderInterval4kg),
          reminder_interval_12kg: Number(reminderInterval12kg),
          reminder_interval_17kg: Number(reminderInterval17kg),
          reminder_interval_21kg: Number(reminderInterval21kg),
          reminder_interval_33kg: Number(reminderInterval33kg),
          reminder_lead_days_4kg: Number(reminderLeadDays4kg),
          reminder_lead_days_12kg: Number(reminderLeadDays12kg),
          reminder_lead_days_17kg: Number(reminderLeadDays17kg),
          reminder_lead_days_21kg: Number(reminderLeadDays21kg),
          reminder_lead_days_33kg: Number(reminderLeadDays33kg),
        }),
        openingPayload.length > 0 ? updateInventoryOpeningBalances(openingPayload) : Promise.resolve(),
      ]);

      await loadSettings();
      setSuccessMsg('Agency configuration, prices, deposits, opening stock, and refill rules saved successfully!');
      showSuccess('Settings saved and synchronized to database successfully!');
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to save settings');
      showError(e.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword) {
      setPasswordError('Please enter a new password.');
      showError('Please enter a new password.');
      return;
    }
    if (newPassword.length < 10 || !/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      const msg = 'Password must be at least 10 characters and include uppercase, lowercase, and a number.';
      setPasswordError(msg);
      showError(msg);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match. Please re-enter.');
      showError('New passwords do not match.');
      return;
    }

    setPasswordLoading(true);
    setPasswordError(null);
    setPasswordSuccess(null);

    try {
      const res = await updatePassword(newPassword);
      if (res.error) {
        setPasswordError(res.error);
        showError(res.error);
      } else {
        setPasswordSuccess(res.success || 'Password updated successfully!');
        showSuccess('Admin password updated successfully in Supabase Auth!');
        setNewPassword('');
        setConfirmPassword('');
      }
    } catch (err: any) {
      setPasswordError(err.message || 'Failed to update password.');
      showError(err.message || 'Failed to update password');
    } finally {
      setPasswordLoading(false);
    }
  };

  const handleEnrollTotp = async () => {
    setMfaError(null);
    setMfaMessage(null);
    setMfaEnrolling(true);
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `SRI-SS-Admin-${new Date().toISOString().slice(0, 10)}`,
      });
      if (error || !data) {
        throw new Error(error?.message || 'Unable to start TOTP enrollment.');
      }
      setMfaEnrollData({
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
      });
      setMfaVerifyCode('');
    } catch (err: any) {
      setMfaError(err?.message || 'Failed to enroll MFA.');
      showError(err?.message || 'Failed to enroll MFA');
    } finally {
      setMfaEnrolling(false);
    }
  };

  const handleVerifyTotpEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaEnrollData) return;
    setMfaError(null);
    setMfaMessage(null);
    setMfaEnrolling(true);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: mfaEnrollData.factorId,
        code: mfaVerifyCode.replace(/\D/g, ''),
      });
      if (error) throw new Error(error.message);
      setMfaEnrollData(null);
      setMfaVerifyCode('');
      setMfaMessage('Two-Factor Authentication (TOTP MFA) is now active on your administrator account.');
      showSuccess('TOTP MFA enabled and verified!');
      await refreshMfaFactors();
    } catch (err: any) {
      setMfaError(err?.message || 'Invalid 6-digit verification code.');
      showError(err?.message || 'Invalid TOTP verification code');
    } finally {
      setMfaEnrolling(false);
    }
  };

  const handleUnenrollTotp = async (factorId: string) => {
    setMfaError(null);
    setMfaMessage(null);
    setMfaEnrolling(true);
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw new Error(error.message);
      setMfaMessage('Authenticator factor removed. Enroll a new device anytime.');
      showSuccess('MFA factor removed cleanly.');
      await refreshMfaFactors();
    } catch (err: any) {
      setMfaError(err?.message || 'Unable to remove MFA factor.');
      showError(err?.message || 'Unable to remove MFA factor');
    } finally {
      setMfaEnrolling(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto w-full min-w-0">
      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-black text-[#111111] dark:text-white tracking-tight flex items-center gap-2.5">
          <SettingsIcon className="w-7 h-7 text-[#E31B23]" /> Agency Settings & Configuration
        </h1>
        <p className="text-xs font-semibold text-[#525252] dark:text-[#A3A3A3] mt-1">
          Configure agency master profile, default cylinder refilling prices, refill reminder schedules, visual theme and admin security
        </p>
      </div>

      {successMsg && (
        <div className="p-4 bg-[#ECFDF5] border border-emerald-200 text-[#059669] text-xs font-bold rounded-2xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#059669]" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 bg-[#FFF1F2] border border-[#FECDD3] text-[#DC2626] text-xs font-bold rounded-2xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Section 1: Application Visual Theme */}
        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-6 rounded-2xl shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#F1F5F9] dark:border-[#262626] pb-3">
            <div className="w-8 h-8 rounded-lg bg-[#FFFBEB] dark:bg-amber-950/40 text-[#D97706] flex items-center justify-center shrink-0 border border-amber-200/60">
              <Sun className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-[#111111] dark:text-white">Application Visual Theme</h3>
              <p className="text-[11px] font-semibold text-[#737373]">Customize light mode, dark mode, or follow operating system</p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
            <div>
              <p className="text-xs font-bold text-[#111111] dark:text-white">Color Mode Selection</p>
              <p className="text-[11px] font-medium text-[#737373]">Instant real-time theme transition with local state persistence</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 border transition-all ${
                  theme === 'light'
                    ? 'bg-[#FFF1F2] text-[#C9151C] border-[#FECDD3] shadow-2xs'
                    : 'bg-white dark:bg-[#1F1F1F] border-[#E5E7EB] dark:border-[#2A2A2A] text-[#525252] dark:text-[#A3A3A3] hover:bg-[#F8FAFC]'
                }`}
              >
                <Sun className="w-4 h-4 text-[#E31B23]" /> Light
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 border transition-all ${
                  theme === 'dark'
                    ? 'bg-[#FFF1F2] text-[#C9151C] border-[#FECDD3] dark:bg-red-950/40 dark:text-red-400 dark:border-red-900/50 shadow-2xs'
                    : 'bg-white dark:bg-[#1F1F1F] border-[#E5E7EB] dark:border-[#2A2A2A] text-[#525252] dark:text-[#A3A3A3] hover:bg-[#F8FAFC]'
                }`}
              >
                <Moon className="w-4 h-4 text-[#E31B23]" /> Dark
              </button>
              <button
                type="button"
                onClick={() => setTheme('system')}
                className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 border transition-all ${
                  theme === 'system'
                    ? 'bg-[#FFF1F2] text-[#C9151C] border-[#FECDD3] shadow-2xs'
                    : 'bg-white dark:bg-[#1F1F1F] border-[#E5E7EB] dark:border-[#2A2A2A] text-[#525252] dark:text-[#A3A3A3] hover:bg-[#F8FAFC]'
                }`}
              >
                <Laptop className="w-4 h-4 text-[#E31B23]" /> System
              </button>
            </div>
          </div>
        </div>

        {/* Section 2: Agency Master Profile */}
        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-6 rounded-2xl shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#F1F5F9] dark:border-[#262626] pb-3">
            <div className="w-8 h-8 rounded-lg bg-[#FFF1F2] dark:bg-red-950/40 text-[#E31B23] flex items-center justify-center shrink-0 border border-[#FECDD3]">
              <Building className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-[#111111] dark:text-white">Agency Master Profile</h3>
              <p className="text-[11px] font-semibold text-[#737373]">Official agency identity displayed on customer invoices and reports</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">Agency Name</label>
              <input
                type="text"
                required
                value={agencyName}
                onChange={(e) => setAgencyName(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#E31B23] focus:ring-2 focus:ring-[#E31B23]/10"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">Subtitle / Tagline</label>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-semibold text-[#111111] dark:text-white focus:outline-none focus:border-[#E31B23] focus:ring-2 focus:ring-[#E31B23]/10"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">Contact Phone</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-bold text-[#111111] dark:text-white focus:outline-none focus:border-[#E31B23] focus:ring-2 focus:ring-[#E31B23]/10"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">Official Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-bold text-[#111111] dark:text-white focus:outline-none focus:border-[#E31B23] focus:ring-2 focus:ring-[#E31B23]/10"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">Agency Office Address</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-semibold text-[#111111] dark:text-white focus:outline-none focus:border-[#E31B23] focus:ring-2 focus:ring-[#E31B23]/10"
            />
          </div>
        </div>

        {/* Section 3: Cylinder Selling Prices (Customer Refill Rates) */}
        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-6 rounded-2xl shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#F1F5F9] dark:border-[#262626] pb-3">
            <div className="w-8 h-8 rounded-lg bg-[#ECFDF5] dark:bg-emerald-950/40 text-[#059669] flex items-center justify-center shrink-0 border border-emerald-200/60">
              <DollarSign className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-[#111111] dark:text-white">Cylinder Selling Prices (₹) — Customer Refill Rates</h3>
              <p className="text-[11px] font-semibold text-[#737373]">Authorized rates charged to customers per refill (used in Sales, Invoices & Add Customer)</p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">4 kg Domestic</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={price4kg}
                  onChange={(e) => setPrice4kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#E31B23] focus:ring-2 focus:ring-[#E31B23]/10"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">12 kg Commercial</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={price12kg}
                  onChange={(e) => setPrice12kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#E31B23] focus:ring-2 focus:ring-[#E31B23]/10"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">17 kg Commercial</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={price17kg}
                  onChange={(e) => setPrice17kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#E31B23] focus:ring-2 focus:ring-[#E31B23]/10"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">21 kg Industrial</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={price21kg}
                  onChange={(e) => setPrice21kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#E31B23] focus:ring-2 focus:ring-[#E31B23]/10"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">33 kg Commercial</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={price33kg}
                  onChange={(e) => setPrice33kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#E31B23] focus:ring-2 focus:ring-[#E31B23]/10"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Section 4: Cylinder Buying Prices (Supplier Acquisition Cost) */}
        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-6 rounded-2xl shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#F1F5F9] dark:border-[#262626] pb-3">
            <div className="w-8 h-8 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-[#0284C7] dark:text-sky-400 flex items-center justify-center shrink-0 border border-sky-200/70 dark:border-sky-900/40">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-[#111111] dark:text-white">Cylinder Buying Prices (₹) — Supplier Stock Acquisition</h3>
              <p className="text-[11px] font-semibold text-[#737373]">Acquisition cost per cylinder paid to suppliers (used in Supplier Purchases & Stock Inflow)</p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">4 kg Buying (Domestic)</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={buyingPrice4kg}
                  onChange={(e) => setBuyingPrice4kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/10"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">12 kg Buying</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={buyingPrice12kg}
                  onChange={(e) => setBuyingPrice12kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/10"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">17 kg Buying</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={buyingPrice17kg}
                  onChange={(e) => setBuyingPrice17kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/10"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">21 kg Buying</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={buyingPrice21kg}
                  onChange={(e) => setBuyingPrice21kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/10"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">33 kg Buying</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={buyingPrice33kg}
                  onChange={(e) => setBuyingPrice33kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/10"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Section 5: Default Security Deposits (Held Cylinder Liability) */}
        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-6 rounded-2xl shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#F1F5F9] dark:border-[#262626] pb-3">
            <div className="w-8 h-8 rounded-lg bg-[#FFFBEB] dark:bg-amber-950/40 text-[#D97706] flex items-center justify-center shrink-0 border border-amber-200/60">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-[#111111] dark:text-white">Default Security Deposits (₹) — Held Refundable Deposits</h3>
              <p className="text-[11px] font-semibold text-[#737373]">Held liability against customer cylinders (NEVER included in Gas Sales or Revenue)</p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">4 kg Deposit</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={deposit4kg}
                  onChange={(e) => setDeposit4kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#D97706] focus:ring-2 focus:ring-[#D97706]/10"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">12 kg Deposit</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={deposit12kg}
                  onChange={(e) => setDeposit12kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#D97706] focus:ring-2 focus:ring-[#D97706]/10"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">17 kg Deposit</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={deposit17kg}
                  onChange={(e) => setDeposit17kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#D97706] focus:ring-2 focus:ring-[#D97706]/10"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">21 kg Deposit</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={deposit21kg}
                  onChange={(e) => setDeposit21kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#D97706] focus:ring-2 focus:ring-[#D97706]/10"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">33 kg Deposit</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-black text-[#737373]">₹</span>
                <input
                  type="number"
                  min="0"
                  value={deposit33kg}
                  onChange={(e) => setDeposit33kg(parseFloat(e.target.value) || 0)}
                  className="w-full pl-7 pr-3 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#D97706] focus:ring-2 focus:ring-[#D97706]/10"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Section 6: Opening Stock Baseline Configuration (Units) */}
        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-6 rounded-2xl shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#F1F5F9] dark:border-[#262626] pb-3">
            <div className="w-8 h-8 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-[#0284C7] dark:text-sky-400 flex items-center justify-center shrink-0 border border-sky-200/70 dark:border-sky-900/40">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-[#111111] dark:text-white">Opening Stock Baseline Configuration (Units)</h3>
              <p className="text-[11px] font-semibold text-[#737373]">Initial full cylinders available before recorded transactions (authoritative warehouse baseline)</p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">4 kg Domestic (Units)</label>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={openingStock4kg}
                onChange={(e) => setOpeningStock4kg(parseInt(e.target.value) || 0)}
                className="w-full px-3.5 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/10"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">12 kg Commercial (Units)</label>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={openingStock12kg}
                onChange={(e) => setOpeningStock12kg(parseInt(e.target.value) || 0)}
                className="w-full px-3.5 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/10"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">17 kg Commercial (Units)</label>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={openingStock17kg}
                onChange={(e) => setOpeningStock17kg(parseInt(e.target.value) || 0)}
                className="w-full px-3.5 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/10"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">21 kg Industrial (Units)</label>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={openingStock21kg}
                onChange={(e) => setOpeningStock21kg(parseInt(e.target.value) || 0)}
                className="w-full px-3.5 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/10"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">33 kg Commercial (Units)</label>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={openingStock33kg}
                onChange={(e) => setOpeningStock33kg(parseInt(e.target.value) || 0)}
                className="w-full px-3.5 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#0284C7] focus:ring-2 focus:ring-[#0284C7]/10"
              />
            </div>
          </div>
        </div>

        {/* Section 7: Customer Refill Reminder Rules */}
        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-6 rounded-2xl shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-[#F1F5F9] dark:border-[#262626] pb-3">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#FFF1F2] dark:bg-red-950/40 text-[#E31B23] flex items-center justify-center shrink-0 border border-[#FECDD3]">
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-black text-[#111111] dark:text-white">Customer Refill Reminder Rules</h3>
                <p className="text-[11px] font-semibold text-[#737373]">Automatic refill intervals and advance notice lead days</p>
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={reminderAutoEnabled}
                onChange={(e) => setReminderAutoEnabled(e.target.checked)}
                className="w-4 h-4 rounded text-[#E31B23] focus:ring-[#E31B23]"
              />
              <span className="text-xs font-bold text-[#111111] dark:text-white">Auto Engine Active</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            <div className="p-3 bg-[#F8FAFC] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-2">
              <span className="font-black text-xs text-[#111111] dark:text-white block">4 kg Domestic</span>
              <div>
                <label className="block text-[10px] font-bold text-[#737373]">Interval (Days)</label>
                <input
                  type="number"
                  min="1"
                  value={reminderInterval4kg}
                  onChange={(e) => setReminderInterval4kg(parseInt(e.target.value) || 14)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-lg text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-[#737373]">Lead Notice (Days)</label>
                <input
                  type="number"
                  min="1"
                  value={reminderLeadDays4kg}
                  onChange={(e) => setReminderLeadDays4kg(parseInt(e.target.value) || 2)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-lg text-xs font-bold"
                />
              </div>
            </div>

            <div className="p-3 bg-[#F8FAFC] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-2">
              <span className="font-black text-xs text-[#111111] dark:text-white block">12 kg Commercial</span>
              <div>
                <label className="block text-[10px] font-bold text-[#737373]">Interval (Days)</label>
                <input
                  type="number"
                  min="1"
                  value={reminderInterval12kg}
                  onChange={(e) => setReminderInterval12kg(parseInt(e.target.value) || 30)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-lg text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-[#737373]">Lead Notice (Days)</label>
                <input
                  type="number"
                  min="1"
                  value={reminderLeadDays12kg}
                  onChange={(e) => setReminderLeadDays12kg(parseInt(e.target.value) || 3)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-lg text-xs font-bold"
                />
              </div>
            </div>

            <div className="p-3 bg-[#F8FAFC] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-2">
              <span className="font-black text-xs text-[#111111] dark:text-white block">17 kg Commercial</span>
              <div>
                <label className="block text-[10px] font-bold text-[#737373]">Interval (Days)</label>
                <input
                  type="number"
                  min="1"
                  value={reminderInterval17kg}
                  onChange={(e) => setReminderInterval17kg(parseInt(e.target.value) || 60)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-lg text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-[#737373]">Lead Notice (Days)</label>
                <input
                  type="number"
                  min="1"
                  value={reminderLeadDays17kg}
                  onChange={(e) => setReminderLeadDays17kg(parseInt(e.target.value) || 5)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-lg text-xs font-bold"
                />
              </div>
            </div>

            <div className="p-3 bg-[#F8FAFC] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-2">
              <span className="font-black text-xs text-[#111111] dark:text-white block">21 kg Industrial</span>
              <div>
                <label className="block text-[10px] font-bold text-[#737373]">Interval (Days)</label>
                <input
                  type="number"
                  min="1"
                  value={reminderInterval21kg}
                  onChange={(e) => setReminderInterval21kg(parseInt(e.target.value) || 60)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-lg text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-[#737373]">Lead Notice (Days)</label>
                <input
                  type="number"
                  min="1"
                  value={reminderLeadDays21kg}
                  onChange={(e) => setReminderLeadDays21kg(parseInt(e.target.value) || 5)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-lg text-xs font-bold"
                />
              </div>
            </div>

            <div className="p-3 bg-[#F8FAFC] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-2">
              <span className="font-black text-xs text-[#111111] dark:text-white block">33 kg Commercial</span>
              <div>
                <label className="block text-[10px] font-bold text-[#737373]">Interval (Days)</label>
                <input
                  type="number"
                  min="1"
                  value={reminderInterval33kg}
                  onChange={(e) => setReminderInterval33kg(parseInt(e.target.value) || 60)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-lg text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-[#737373]">Lead Notice (Days)</label>
                <input
                  type="number"
                  min="1"
                  value={reminderLeadDays33kg}
                  onChange={(e) => setReminderLeadDays33kg(parseInt(e.target.value) || 5)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-lg text-xs font-bold"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Section 8: Multi-Administrator Access Control */}
        <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-6 rounded-2xl shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-[#F1F5F9] dark:border-[#262626] pb-3">
            <div className="w-8 h-8 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-[#0284C7] dark:text-sky-400 flex items-center justify-center shrink-0 border border-sky-200/70 dark:border-sky-900/40">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-[#111111] dark:text-white">Administrator Access Control</h3>
              <p className="text-[11px] font-semibold text-[#737373]">Authorized administrator accounts with PostgreSQL RLS access</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-4 bg-[#F8FAFC] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-1">
              <span className="font-extrabold text-[#E31B23] block text-[11px] uppercase tracking-wider">Administrator 1 (Owner)</span>
              <p className="text-[#111111] dark:text-white font-black text-sm">Harikanth</p>
              <p className="text-[#737373] font-mono text-[11px]">sshk5318@gmail.com</p>
            </div>
            <div className="p-4 bg-[#F8FAFC] dark:bg-[#1F1F1F] rounded-xl border border-[#E5E7EB] dark:border-[#2A2A2A] space-y-1">
              <span className="font-extrabold text-[#E31B23] block text-[11px] uppercase tracking-wider">Administrator 2 (Executive Admin)</span>
              <p className="text-[#111111] dark:text-white font-black text-sm">Selvaraj</p>
              <p className="text-[#737373] font-mono text-[11px]">selvarajkm33@gmail.com</p>
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto flex items-center justify-center gap-2 bg-[#E31B23] hover:bg-[#C9151C] active:bg-[#A90F16] text-white font-black text-xs px-6 py-3 min-h-[44px] rounded-[12px] shadow-[0_6px_18px_rgba(227,27,35,0.16)] transition-all disabled:opacity-50 active:scale-98"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving Settings...' : 'Save Settings, Prices, Opening Stock & Rules'}</span>
          </button>
        </div>
      </form>

      {/* Section 9: Change Administrator Password */}
      <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-6 rounded-2xl shadow-xs space-y-4">
        <div className="flex items-center gap-3 border-b border-[#F1F5F9] dark:border-[#262626] pb-3">
          <div className="w-8 h-8 rounded-lg bg-[#FFF1F2] dark:bg-red-950/40 text-[#E31B23] flex items-center justify-center shrink-0 border border-[#FECDD3]">
            <KeyRound className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-black text-[#111111] dark:text-white">Change Account Password</h3>
            <p className="text-[11px] font-semibold text-[#737373]">Update administrator password securely in Supabase Auth</p>
          </div>
        </div>

        {passwordSuccess && (
          <div className="p-3.5 bg-[#F0FDF4] border border-emerald-200 text-[#16A34A] rounded-xl text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A]" />
            <span>{passwordSuccess}</span>
          </div>
        )}

        {passwordError && (
          <div className="p-3.5 bg-[#FFF1F2] border border-[#FECDD3] text-[#DC2626] rounded-xl text-xs font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
            <span>{passwordError}</span>
          </div>
        )}

        <form onSubmit={handlePasswordChange} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">
                New Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#737373] absolute left-3.5 top-3" />
                <input
                  type={showNew ? 'text' : 'password'}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min. 10 chars (upper, lower & number)"
                  className="w-full pl-10 pr-11 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#E31B23] focus:ring-2 focus:ring-[#E31B23]/10"
                />
                <button
                  type="button"
                  aria-label={showNew ? 'Hide password' : 'Show password'}
                  onClick={() => setShowNew(!showNew)}
                  className="absolute right-3 top-2.5 p-1 text-[#737373] hover:text-[#111111] dark:hover:text-white focus:outline-none"
                >
                  {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#525252] dark:text-[#D4D4D4] mb-1.5">
                Confirm New Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#737373] absolute left-3.5 top-3" />
                <input
                  type={showConfirm ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm password"
                  className="w-full pl-10 pr-11 py-2.5 bg-white dark:bg-[#1F1F1F] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black text-[#111111] dark:text-white focus:outline-none focus:border-[#E31B23] focus:ring-2 focus:ring-[#E31B23]/10"
                />
                <button
                  type="button"
                  aria-label={showConfirm ? 'Hide password' : 'Show password'}
                  onClick={() => setShowConfirm(!showConfirm)}
                  className="absolute right-3 top-2.5 p-1 text-[#737373] hover:text-[#111111] dark:hover:text-white focus:outline-none"
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={passwordLoading || !newPassword}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] bg-[#111111] dark:bg-white text-white dark:text-[#111111] text-xs font-black rounded-xl hover:bg-black dark:hover:bg-slate-100 transition-all disabled:opacity-50"
            >
              <KeyRound className="w-4 h-4" />
              <span>{passwordLoading ? 'Updating...' : 'Update Password'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Section 10: Two-Factor Authentication (TOTP MFA) */}
      <div className="saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] p-6 rounded-2xl shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#F1F5F9] dark:border-[#262626] pb-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#ECFDF5] dark:bg-emerald-950/40 text-[#059669] flex items-center justify-center shrink-0 border border-emerald-200/70">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-[#111111] dark:text-white">Two-Factor Authentication (TOTP MFA)</h3>
              <p className="text-[11px] font-semibold text-[#737373]">Protect administrator login using Google Authenticator, Authy, or 1Password</p>
            </div>
          </div>
          {!mfaEnrollData && (
            <button
              type="button"
              onClick={handleEnrollTotp}
              disabled={mfaEnrolling}
              className="px-4 py-2 min-h-[40px] bg-[#E31B23] hover:bg-[#C9151C] text-white text-xs font-black rounded-xl transition-all disabled:opacity-50 shrink-0"
            >
              {mfaEnrolling ? 'Preparing...' : 'Enroll Authenticator App'}
            </button>
          )}
        </div>

        {mfaMessage && (
          <div className="p-3.5 bg-[#F0FDF4] border border-emerald-200 text-[#16A34A] rounded-xl text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A]" />
            <span>{mfaMessage}</span>
          </div>
        )}

        {mfaError && (
          <div className="p-3.5 bg-[#FFF1F2] border border-[#FECDD3] text-[#DC2626] rounded-xl text-xs font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
            <span>{mfaError}</span>
          </div>
        )}

        {mfaEnrollData && (
          <form onSubmit={handleVerifyTotpEnroll} className="p-4 bg-[#FAFAFA] dark:bg-[#1F1F1F] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded-xl space-y-4">
            <div className="flex flex-col sm:flex-row items-center gap-4">
              <img
                src={mfaEnrollData.qrCode}
                alt="TOTP MFA QR Code"
                className="w-36 h-36 bg-white p-2 rounded-xl border border-[#E5E5E5]"
              />
              <div className="space-y-2 text-xs">
                <p className="font-black text-[#111111] dark:text-white">Scan QR Code in Authenticator App</p>
                <p className="text-[#525252] dark:text-[#D4D4D4] font-semibold">
                  Or enter secret manually:{' '}
                  <code className="px-2 py-0.5 bg-white dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#2A2A2A] rounded font-mono select-all">
                    {mfaEnrollData.secret}
                  </code>
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                    value={mfaVerifyCode}
                    onChange={(e) => setMfaVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6-digit code"
                    className="w-36 px-3 py-2 bg-white dark:bg-[#171717] border border-[#D1D5DB] dark:border-[#2A2A2A] rounded-xl text-xs font-black tracking-widest"
                  />
                  <button
                    type="submit"
                    disabled={mfaEnrolling || mfaVerifyCode.length !== 6}
                    className="px-4 py-2 bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-black rounded-xl disabled:opacity-50"
                  >
                    Verify & Activate
                  </button>
                  <button
                    type="button"
                    onClick={() => setMfaEnrollData(null)}
                    className="px-3 py-2 text-xs font-bold text-[#737373]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}

        <div className="space-y-2">
          {mfaFactors.filter((f) => f.status === 'verified').length === 0 ? (
            <p className="text-xs font-semibold text-[#737373]">
              No verified TOTP authenticator enrolled yet. Existing password login remains active so you are never locked out; enrolling an authenticator upgrades logins to MFA (AAL2).
            </p>
          ) : (
            mfaFactors
              .filter((f) => f.status === 'verified')
              .map((factor) => (
                <div
                  key={factor.id}
                  className="flex items-center justify-between p-3 bg-[#F8FAFC] dark:bg-[#1F1F1F] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-xl text-xs"
                >
                  <div className="flex items-center gap-2 font-black text-[#111111] dark:text-white">
                    <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
                    <span>{factor.friendly_name || 'Authenticator App (TOTP)'}</span>
                    <span className="px-2 py-0.5 text-[10px] rounded-full bg-emerald-100 text-emerald-800 font-black">VERIFIED</span>
                  </div>
                  <button
                    type="button"
                    disabled={mfaEnrolling}
                    onClick={() => handleUnenrollTotp(factor.id)}
                    className="px-3 py-1.5 text-[11px] font-bold text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg"
                  >
                    Remove Device
                  </button>
                </div>
              ))
          )}
        </div>
      </div>
    </div>
  );
};

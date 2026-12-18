# SRI SS GAS AGENCY V2.0 — SECURITY AUDIT & HARDENING REPORT

**Assessment Standard:** OWASP Top 10 (2021) & ASVS Level 2 Controls  
**Scope:** React/TypeScript SPA, Supabase Auth/PostgreSQL/Storage, Netlify Hosting & Dependencies

> **Security Posture Disclaimer:** No connected web application can honestly be claimed as "completely unhackable." Security is risk reduction through layered defenses, strict authorization, least privilege, and ongoing patching.

---

## 1. Vulnerabilities Fixed in V2.0

| ID | Severity | Vulnerability / Gap | Remediation Implemented | Verification |
| --- | --- | --- | --- | --- |
| SEC-01 | **Critical** | Missing HTTP Security Headers & CSP on Netlify | Created [`netlify.toml`](netlify.toml) with strict `Content-Security-Policy` (`frame-ancestors 'none'`, `object-src 'none'`), HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`. | Verified in [`test_v2_verification.mjs`](test_v2_verification.mjs) |
| SEC-02 | **Critical** | Client-side multi-table financial & inventory writes / `GREATER()` SQL bug | Built atomic PostgreSQL `SECURITY DEFINER` RPCs (`create_sale_transaction_v2`, `cancel_sale_transaction_v2`, `create_supplier_purchase_v2`, `record_supplier_empty_return_v2`, `add_supplier_payment_v2`, `create_expense_v2`) + fixed `update_supplier_purchase`. | Pending DB migration apply; anon call rejection verified live |
| SEC-03 | **High** | Admin account email enumeration on public `/login` screen | Removed exposed administrator emails (`sshk5318@gmail.com`, `selvarajkm33@gmail.com`) and sample email placeholders from [`src/pages/Login.tsx`](src/pages/Login.tsx). | Verified in [`test_playwright_v2.mjs`](test_playwright_v2.mjs) & static test |
| SEC-04 | **High** | Weak minimum password length (`6` chars) | Enforced `>=10` character policy with uppercase, lowercase, and digit requirements in [`src/context/AuthContext.tsx`](src/context/AuthContext.tsx) and [`src/pages/ResetPassword.tsx`](src/pages/ResetPassword.tsx). | Verified live in Playwright UI test on `/reset-password` |
| SEC-05 | **High** | Vulnerable dependencies (`15` advisories incl. `cross-spawn` critical, `vite`, `react-router`, `source-map-js`, `brace-expansion`) | Ran non-breaking `npm audit fix`, dropping total advisories from **15 -> 5** (`0` critical, `1` high, `4` moderate build-time deps). | Verified via `npm audit` output |
| SEC-06 | **High** | Proof document exposure window (`3600s` TTL, 25 MB limit mismatch, missing magic-byte check, sensitive filenames in audit metadata) | Reduced signed URL TTL to `120s`, aligned 10 MB upload cap + magic-byte signature validation (`JPEG`/`PNG`/`PDF`), `upsert: false`, orphan cleanup, and redacted filenames from audit metadata ([`src/lib/db.ts`](src/lib/db.ts), [`src/lib/customerProofsPdfExport.ts`](src/lib/customerProofsPdfExport.ts)). | Verified in static + unit checks |
| SEC-07 | **Medium** | CSV / Spreadsheet Formula Injection in exports | Added OWASP formula-neutralizing cell escaping (`^[=+@\t\r]|^-(?!\d+(\.\d+)?$)`) in [`src/lib/supplierExport.ts`](src/lib/supplierExport.ts) and [`src/pages/Reports.tsx`](src/pages/Reports.tsx). | Verified in [`test_v2_verification.mjs`](test_v2_verification.mjs) |
| SEC-08 | **Medium** | Production source map configuration & zoom accessibility restriction | Explicitly set `build.sourcemap: false` in [`vite.config.ts`](vite.config.ts) and removed `user-scalable=no` from [`index.html`](index.html). | Verified `0` `.map` files in `dist/assets/` |

---

## 2. Live Database & Application Verification Checks

1. **Row-Level Security (Live `anon` Role Test):**
   - Direct anonymous `SELECT` queries against `customers`, `purchases`, `payments`, `supplier_purchases`, `audit_logs`, and `cylinder_types` return `0` rows (`test_hardening_verification.mjs` + `test_v2_verification.mjs` against `fvhrydfquqkyyrbahzxh`).
   - Direct anonymous listing on private `customer-documents` storage fails cleanly.
   - Anonymous RPC execution of `merge_customers`, `cancel_supplier_purchase`, `delete_supplier_purchase`, `remove_customer_purchase`, and `update_supplier_purchase` is rejected cleanly.
2. **Route Protection (Playwright E2E):**
   - Unauthenticated requests to `/`, `/customers`, `/purchases`, `/cylinders`, `/supplier-purchases`, `/expenses`, `/reports`, and `/settings` all redirect immediately to `/login`.
3. **Secrets & Code Hygiene:**
   - `.env` is ignored by `.gitignore` and contains only `VITE_SUPABASE_ANON_KEY` (`sb_publishable_...`, length 46).
   - Zero `dangerouslySetInnerHTML`, zero `service_role` keys, and zero secret patterns across `src/` and `dist/assets/`.

---

## 3. Residual Risks & Operational Actions Required

1. **`xlsx` (`0.18.5`) High Advisory (No Upstream Fix on npm):** Retained strictly write-only in [`src/lib/supplierExport.ts`](src/lib/supplierExport.ts) for generating local admin `.xlsx` downloads from trusted DB rows (`XLSX.read` / untrusted workbook parsing is **never** called). Recommended V2.1 follow-up: replace with ExcelJS or pure CSV if strict zero-advisory `npm audit` compliance is required.
2. **Dev/Build Tooling Moderate Advisories (`glob`/`minimatch` via `vite-plugin-pwa 1.3.0`):** Build-time only; do not execute in the browser runtime (`npm audit fix --force` would downgrade `vite-plugin-pwa` to `1.1.0`).
3. **Supabase Dashboard Configuration (Requires Owner Console Action):**
   - Enable **Leaked Password Protection** (HaveIBeenPwned check) under Supabase Auth → Password Security.
   - Review the unconfirmed 3rd `auth.users` account (`sri***@gmail.com`) observed during Phase 0 audit and confirm **Disable Public Signups** if only invited/pre-seeded admins should log in.
4. **Execute Pending V2 SQL Migrations:** Run [`20261202000001`](supabase/migrations/20261202000001_v2_security_search_and_export_hardening.sql) and [`20261202000002`](supabase/migrations/20261202000002_v2_inventory_supplier_expenses_and_finance.sql) in Supabase so `rate_limit_events`, private buckets (`supplier-bills`, `expense-receipts`), and atomic financial RPCs are active in the live schema.

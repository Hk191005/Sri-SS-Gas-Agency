/**
 * SRI SS GAS AGENCY V2.0 — Phase 22 Controlled Financial & Inventory Reconciliation Suite
 * Executes the REAL production calculation engines (`computeFinancialReportFromDatasets`
 * & `computeMonthlyInventoryFromDatasets`) against controlled, deterministic datasets.
 * Zero production database writes; zero mocked formulas.
 */
import assert from 'node:assert/strict';
import { createServer } from 'vite';

let passed = 0;
let failed = 0;

function pass(name, detail = '') {
  passed += 1;
  console.log(`PASS: ${name}${detail ? ` (${detail})` : ''}`);
}
function fail(name, err) {
  failed += 1;
  console.error(`FAIL: ${name} -> ${err?.message || err}`);
}
async function check(name, fn) {
  try {
    const detail = await fn();
    pass(name, typeof detail === 'string' ? detail : '');
  } catch (err) {
    fail(name, err);
  }
}

console.log('================================================================');
console.log('SRI SS GAS AGENCY V2.0 — PHASE 22 FINANCIAL RECONCILIATION');
console.log('================================================================');

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
});

try {
  const financeDb = await vite.ssrLoadModule('/src/lib/financeDb.ts');
  const dbMod = await vite.ssrLoadModule('/src/lib/db.ts');

  const cyl12 = { id: 'cyl-12', name: '12KG Commercial', weight_kg: 12, default_price: 1200, is_active: true };
  const cyl33 = { id: 'cyl-33', name: '33KG Industrial', weight_kg: 33, default_price: 4000, is_active: true };

  // 1. Exact Phase 22 Controlled Benchmark Scenario
  await check('Phase 22 Benchmark Scenario reconciles Revenue, COGS, GP, NOP, Withdrawals, Stock, Deposit & Cash (-56,000)', () => {
    const startDate = '2026-11-01';
    const endDate = '2026-11-30';

    const suppPurchases = [
      {
        id: 'sp-1',
        purchase_code: 'SPUR-0001',
        supplier_name: 'Delta Gas Corp',
        purchase_source: 'manual',
        invoice_number: 'INV-100',
        invoice_date: '2026-11-02',
        subtotal: 100000,
        tax_amount: 0,
        additional_charges: 0,
        discount_amount: 0,
        deposit_total: 20000,
        total_amount: 120000,
        amount_paid: 120000,
        outstanding_amount: 0,
        status: 'confirmed',
        created_at: '2026-11-02T10:00:00Z',
        items: [
          {
            id: 'spi-1',
            supplier_purchase_id: 'sp-1',
            cylinder_type_id: cyl12.id,
            quantity: 100,
            unit_price: 1000,
            tax_amount: 0,
            total_price: 100000,
            empty_returned_qty: 0,
            empty_unreturned_qty: 100,
            deposit_per_cylinder: 200,
            deposit_amount: 20000,
          },
        ],
        payments: [
          {
            id: 'spay-1',
            supplier_purchase_id: 'sp-1',
            amount: 120000,
            payment_method: 'bank_transfer',
            payment_date: '2026-11-02',
            created_at: '2026-11-02T10:00:00Z',
          },
        ],
      },
    ];

    const purchases = [
      {
        id: 'sale-1',
        purchase_code: 'PUR-0001',
        customer_id: 'cust-1',
        purchase_date: '2026-11-10',
        total_gas_amount: 72000,
        status: 'completed',
        created_at: '2026-11-10T10:00:00Z',
        items: [
          {
            id: 'pi-1',
            purchase_id: 'sale-1',
            cylinder_type_id: cyl12.id,
            quantity: 60,
            unit_price: 1200,
            total_price: 72000,
          },
        ],
      },
    ];

    const payments = [
      {
        id: 'pay-1',
        customer_id: 'cust-1',
        purchase_id: 'sale-1',
        amount: 72000,
        payment_method: 'upi',
        payment_date: '2026-11-10',
        status: 'paid',
        created_at: '2026-11-10T10:00:00Z',
      },
    ];

    const movements = [
      {
        cylinder_type_id: cyl12.id,
        movement_type: 'returned',
        movement_date: '2026-11-12',
        notes: 'Returned 60 cylinders (12KG Commercial)',
        quantity: 60,
      },
    ];

    const expenses = [
      {
        id: 'exp-1',
        expense_code: 'EXP-0001',
        expense_date: '2026-11-15',
        category: 'business_operating',
        classification: 'business',
        title: 'Delivery Van Maintenance',
        amount: 5000,
        amount_paid: 5000,
        outstanding_amount: 0,
        payment_method: 'cash',
        payment_status: 'paid',
        recurrence_type: 'one_time',
        is_loan_principal: false,
        is_cancelled: false,
        created_at: '2026-11-15T10:00:00Z',
        payments: [
          { id: 'ep-1', expense_id: 'exp-1', amount: 5000, payment_date: '2026-11-15', payment_method: 'cash', created_at: '2026-11-15T10:00:00Z' },
        ],
      },
      {
        id: 'exp-2',
        expense_code: 'EXP-0002',
        expense_date: '2026-11-20',
        category: 'personal',
        classification: 'personal',
        title: 'Owner Personal Withdrawal',
        amount: 3000,
        amount_paid: 3000,
        outstanding_amount: 0,
        payment_method: 'bank_transfer',
        payment_status: 'paid',
        recurrence_type: 'one_time',
        is_loan_principal: false,
        is_cancelled: false,
        created_at: '2026-11-20T10:00:00Z',
        payments: [
          { id: 'ep-2', expense_id: 'exp-2', amount: 3000, payment_date: '2026-11-20', payment_method: 'bank_transfer', created_at: '2026-11-20T10:00:00Z' },
        ],
      },
    ];

    const suppDeposits = [
      {
        id: 'sdep-1',
        supplier_company_id: null,
        supplier_name: 'Delta Gas Corp',
        supplier_purchase_id: 'sp-1',
        cylinder_type_id: cyl12.id,
        deposit_date: '2026-11-02',
        pending_return_qty: 100,
        deposit_per_cylinder: 200,
        total_deposit_amount: 20000,
        deposit_paid: 20000,
        deposit_refunded: 0,
        deposit_adjusted: 0,
        outstanding_deposit: 20000,
        status: 'open',
        created_at: '2026-11-02T10:00:00Z',
        settlements: [],
      },
    ];

    const inv = dbMod.computeMonthlyInventoryFromDatasets({
      startDate,
      endDate,
      types: [cyl12],
      purchases,
      deliveries: [],
      openingBalances: [],
      suppPurchases,
      movements,
    });

    assert.equal(inv.items[0].opening_full, 0);
    assert.equal(inv.items[0].closing_full, 40);
    assert.equal(inv.items[0].closing_empty, 60);

    const rep = financeDb.computeFinancialReportFromDatasets({
      filters: { startDate, endDate },
      purchases,
      payments,
      deposits: [],
      cylinderTypes: [cyl12],
      suppPurchases,
      suppDeposits,
      expenses,
      inventoryItems: inv.items,
    });

    assert.equal(rep.net_sales, 72000);
    assert.equal(rep.cost_of_goods_sold, 60000);
    assert.equal(rep.gross_profit, 12000);
    assert.equal(rep.operating_expenses, 5000);
    assert.equal(rep.net_operating_profit, 7000);
    assert.equal(rep.personal_expenses, 3000);
    assert.equal(rep.inventory_valuation, 40000);
    assert.equal(rep.supplier_deposits_refundable, 20000);
    assert.equal(rep.cash_inflows, 72000);
    assert.equal(rep.cash_outflows, 128000);
    assert.equal(rep.net_cash_movement, -56000);
    assert.equal(rep.missing_cost_records.length, 0);
    return 'All 10 benchmark assertions matched exact rupee figures';
  });

  // 2. Multi-capacity + Weighted Average Cost + Partial Payments + Credit Balances
  await check('Weighted Average Cost across batches & multiple capacities reconciles COGS, inventory & AP/AR balances', () => {
    const startDate = '2026-11-01';
    const endDate = '2026-11-30';
    const suppPurchases = [
      {
        id: 'sp-a', purchase_code: 'SP-A', supplier_name: 'Alpha Gas', purchase_source: 'manual',
        invoice_number: 'A1', invoice_date: '2026-11-01', subtotal: 10000, tax_amount: 0,
        deposit_total: 0, total_amount: 10000, amount_paid: 10000, outstanding_amount: 0, status: 'confirmed', created_at: '',
        items: [{ id: 'i1', supplier_purchase_id: 'sp-a', cylinder_type_id: cyl12.id, quantity: 10, unit_price: 1000, total_price: 10000 }],
        payments: [{ id: 'py1', supplier_purchase_id: 'sp-a', amount: 10000, payment_date: '2026-11-01', payment_method: 'cash', created_at: '' }],
      },
      {
        id: 'sp-b', purchase_code: 'SP-B', supplier_name: 'Alpha Gas', purchase_source: 'manual',
        invoice_number: 'A2', invoice_date: '2026-11-05', subtotal: 24000, tax_amount: 0,
        deposit_total: 0, total_amount: 24000, amount_paid: 14000, outstanding_amount: 10000, status: 'confirmed', created_at: '',
        items: [
          { id: 'i2', supplier_purchase_id: 'sp-b', cylinder_type_id: cyl12.id, quantity: 10, unit_price: 1200, total_price: 12000 },
          { id: 'i3', supplier_purchase_id: 'sp-b', cylinder_type_id: cyl33.id, quantity: 3, unit_price: 4000, total_price: 12000 },
        ],
        payments: [{ id: 'py2', supplier_purchase_id: 'sp-b', amount: 14000, payment_date: '2026-11-05', payment_method: 'upi', created_at: '' }],
      },
      // Cancelled purchase must be excluded cleanly
      {
        id: 'sp-c', purchase_code: 'SP-C', supplier_name: 'Alpha Gas', purchase_source: 'manual',
        invoice_number: 'A3', invoice_date: '2026-11-06', subtotal: 99999, tax_amount: 0,
        deposit_total: 0, total_amount: 99999, amount_paid: 0, outstanding_amount: 99999, status: 'cancelled', created_at: '',
        items: [{ id: 'i4', supplier_purchase_id: 'sp-c', cylinder_type_id: cyl12.id, quantity: 50, unit_price: 2000, total_price: 99999 }],
        payments: [],
      },
    ];
    // WAC cyl12 = (10000 + 12000) / 20 = 1100; cyl33 = 4000
    const purchases = [
      {
        id: 's1', purchase_code: 'P1', customer_id: 'c1', purchase_date: '2026-11-12', total_gas_amount: 21000, status: 'completed', created_at: '',
        items: [
          { id: 'si1', purchase_id: 's1', cylinder_type_id: cyl12.id, quantity: 10, unit_price: 1300, total_price: 13000 },
          { id: 'si2', purchase_id: 's1', cylinder_type_id: cyl33.id, quantity: 2, unit_price: 4000, total_price: 8000 },
        ],
      },
    ];
    const payments = [
      { id: 'cp1', customer_id: 'c1', purchase_id: 's1', amount: 15000, payment_method: 'cash', payment_date: '2026-11-12', status: 'partial', created_at: '' },
    ];
    const inv = dbMod.computeMonthlyInventoryFromDatasets({
      startDate, endDate, types: [cyl12, cyl33], purchases, deliveries: [], openingBalances: [], suppPurchases, movements: [],
    });
    const rep = financeDb.computeFinancialReportFromDatasets({
      filters: { startDate, endDate }, purchases, payments, deposits: [], cylinderTypes: [cyl12, cyl33], suppPurchases, suppDeposits: [], expenses: [], inventoryItems: inv.items,
    });
    // COGS = 10*1100 + 2*4000 = 19000; Inv = 10*1100 + 1*4000 = 15000
    assert.equal(rep.cost_of_goods_sold, 19000);
    assert.equal(rep.gross_profit, 2000);
    assert.equal(rep.inventory_valuation, 15000);
    assert.equal(rep.customer_outstanding_balances, 6000);
    assert.equal(rep.supplier_outstanding_balances, 10000);
    return 'WAC 1100/4000, cancelled SP excluded, AR 6000, AP 10000';
  });

  // 3. Sales Returns, Loan Principal Separation, Deposit Cash Refund, Month Carry-Forward & Missing Cost
  await check('Sales cancellation identity, Loan principal separation, Deposit refund cashflow, Carry-forward & Missing cost disclosure', () => {
    const purchases = [
      { id: 's-ok', purchase_code: 'P10', customer_id: 'c1', purchase_date: '2026-10-15', total_gas_amount: 12000, status: 'completed', created_at: '', items: [{ id: 'x1', purchase_id: 's-ok', cylinder_type_id: cyl12.id, quantity: 10, unit_price: 1200, total_price: 12000 }] },
      { id: 's-can', purchase_code: 'P11', customer_id: 'c1', purchase_date: '2026-10-16', total_gas_amount: 6000, return_amount: 6000, status: 'cancelled', created_at: '', items: [{ id: 'x2', purchase_id: 's-can', cylinder_type_id: cyl12.id, quantity: 5, unit_price: 1200, total_price: 6000 }] },
      // Missing supplier cost for cyl33
      { id: 's-nocost', purchase_code: 'P12', customer_id: 'c1', purchase_date: '2026-10-18', total_gas_amount: 5000, status: 'completed', created_at: '', items: [{ id: 'x3', purchase_id: 's-nocost', cylinder_type_id: cyl33.id, quantity: 1, unit_price: 5000, total_price: 5000 }] },
    ];
    const suppPurchases = [
      { id: 'sp-oct', purchase_code: 'SP10', supplier_name: 'S', purchase_source: 'manual', invoice_number: 'O1', invoice_date: '2026-10-05', subtotal: 25000, tax_amount: 0, total_amount: 25000, amount_paid: 25000, outstanding_amount: 0, status: 'confirmed', created_at: '', items: [{ id: 'i10', supplier_purchase_id: 'sp-oct', cylinder_type_id: cyl12.id, quantity: 25, unit_price: 1000, total_price: 25000 }], payments: [] },
    ];
    const expenses = [
      {
        id: 'e-loan', expense_code: 'E1', expense_date: '2026-10-20', category: 'loan_repayment', classification: 'business', title: 'Truck Loan Principal',
        amount: 10000, amount_paid: 10000, outstanding_amount: 0, payment_method: 'bank_transfer', payment_status: 'paid', recurrence_type: 'one_time', is_loan_principal: true, is_cancelled: false, created_at: '',
        payments: [{ id: 'ep1', expense_id: 'e-loan', amount: 10000, payment_date: '2026-10-20', payment_method: 'bank_transfer', created_at: '' }],
      },
      {
        id: 'e-prior-paid-now', expense_code: 'E2', expense_date: '2026-09-28', category: 'electricity', classification: 'business', title: 'Prior Bill Paid Oct',
        amount: 1500, amount_paid: 1500, outstanding_amount: 0, payment_method: 'upi', payment_status: 'paid', recurrence_type: 'one_time', is_loan_principal: false, is_cancelled: false, created_at: '',
        payments: [{ id: 'ep2', expense_id: 'e-prior-paid-now', amount: 1500, payment_date: '2026-10-03', payment_method: 'upi', created_at: '' }],
      },
    ];
    const suppDeposits = [
      {
        id: 'sd-1', supplier_company_id: null, supplier_name: 'S', supplier_purchase_id: 'sp-oct', cylinder_type_id: cyl12.id, deposit_date: '2026-10-05',
        pending_return_qty: 0, deposit_per_cylinder: 500, total_deposit_amount: 5000, deposit_paid: 5000, deposit_refunded: 2000, deposit_adjusted: 0, outstanding_deposit: 3000, status: 'partially_settled', created_at: '',
        settlements: [{ id: 'st1', supplier_deposit_id: 'sd-1', settlement_date: '2026-10-25', empty_returned_qty: 4, settlement_type: 'cash_refund', settlement_amount: 2000, created_at: '' }],
      },
    ];

    const invOct = dbMod.computeMonthlyInventoryFromDatasets({
      startDate: '2026-10-01', endDate: '2026-10-31', types: [cyl12, cyl33], purchases, deliveries: [], openingBalances: [], suppPurchases, movements: [],
    });
    const invNov = dbMod.computeMonthlyInventoryFromDatasets({
      startDate: '2026-11-01', endDate: '2026-11-30', types: [cyl12, cyl33], purchases, deliveries: [], openingBalances: [], suppPurchases, movements: [],
    });

    // Oct closing must strictly equal Nov opening (25 received - 10 sold = 15, cancelled sale excluded!)
    assert.equal(invOct.items[0].closing_full, 15);
    assert.equal(invNov.items[0].opening_full, invOct.items[0].closing_full);

    const rep = financeDb.computeFinancialReportFromDatasets({
      filters: { startDate: '2026-10-01', endDate: '2026-10-31' },
      purchases, payments: [], deposits: [], cylinderTypes: [cyl12, cyl33], suppPurchases, suppDeposits, expenses, inventoryItems: invOct.items,
    });

    assert.equal(rep.gross_sales_revenue, 23000);
    assert.equal(rep.sales_returns, 6000);
    assert.equal(rep.net_sales, 17000);
    assert.equal(rep.net_sales, financeDb.roundINR(rep.gross_sales_revenue - rep.sales_discounts - rep.sales_returns));
    assert.equal(rep.operating_expenses, 0);
    assert.equal(rep.loan_principal_repayments, 10000);
    assert.equal(rep.cash_inflows, 2000); // Cash deposit refund received
    assert.equal(rep.cash_outflows, 11500); // Loan repayment + prior month bill paid Oct 3
    assert.equal(rep.missing_cost_records.length, 1);
    assert.equal(rep.missing_cost_records[0].cylinder_type_id, cyl33.id);
    return 'Carry-forward (15 === 15), returns identity, loan sep & missing-cost disclosure verified';
  });
} finally {
  await vite.close();
}

console.log('================================================================');
console.log(`PHASE 22 RECONCILIATION: ${passed} PASSED | ${failed} FAILED`);
console.log('================================================================');
if (failed > 0) process.exit(1);

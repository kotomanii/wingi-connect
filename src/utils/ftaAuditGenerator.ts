import { BillingRecord, ConsumableExpense } from '../types';
import { WINGI_COMPANY_INFO } from './companyInfo';
import { formatDateTimeDDMMYYYY } from './dateFormat';

export interface FafAuditPeriod {
  startDate: string;
  endDate: string;
  taxPeriodName?: string;
}

/**
 * Clean string for CSV / XML formatting
 */
const sanitize = (val: any): string => {
  if (val === undefined || val === null) return '';
  return String(val).replace(/[\r\n\t]/g, ' ').trim();
};

/**
 * Generates the official UAE Federal Tax Authority (FTA) Tax Audit File in CSV format (FAF v1.0.0)
 * Compliant with UAE Federal Decree-Law No. (8) of 2017 on Value Added Tax
 */
export function generateFafCsv(
  billingRecords: BillingRecord[],
  expenses: ConsumableExpense[] = [],
  period?: FafAuditPeriod
): string {
  const today = new Date().toISOString().split('T')[0];
  const periodStart = period?.startDate || '2026-01-01';
  const periodEnd = period?.endDate || today;

  // Filter supplies within period
  const filteredSupplies = billingRecords.filter((b) => {
    const invDate = b.paidDate || b.dueDate || b.createdAt?.split('T')[0] || '';
    if (!invDate) return true;
    return invDate >= periodStart && invDate <= periodEnd;
  });

  // Filter purchases within period
  const filteredPurchases = expenses.filter((e) => {
    const expDate = e.purchaseDate || e.createdAt?.split('T')[0] || '';
    if (!expDate) return true;
    return expDate >= periodStart && expDate <= periodEnd;
  });

  // Calculate Aggregates
  let totalSuppliesNet = 0;
  let totalSuppliesVat = 0;
  let totalSuppliesGross = 0;

  filteredSupplies.forEach((b) => {
    const gross = Number(b.amountDue) || 0;
    const net = Math.round((gross / 1.05) * 100) / 100;
    const vat = Math.round((gross - net) * 100) / 100;
    totalSuppliesNet += net;
    totalSuppliesVat += vat;
    totalSuppliesGross += gross;
  });

  let totalPurchasesNet = 0;
  let totalPurchasesVat = 0;

  filteredPurchases.forEach((e) => {
    const gross = Number(e.totalAmount || e.price || 0);
    const net = Math.round((gross / 1.05) * 100) / 100;
    const vat = Math.round((gross - net) * 100) / 100;
    totalPurchasesNet += net;
    totalPurchasesVat += vat;
  });

  const lines: string[] = [];

  // --- 1. HEADER SECTION ---
  lines.push('SECTION,FIELD_NAME,FIELD_VALUE');
  lines.push(`HEADER,FAF_VERSION,1.0.0`);
  lines.push(`HEADER,CREATION_DATE,${formatDateTimeDDMMYYYY(new Date())}`);
  lines.push(`HEADER,TAX_AUTHORITY,FEDERAL TAX AUTHORITY (FTA) - UNITED ARAB EMIRATES`);
  lines.push(`HEADER,COMPANY_NAME_EN,"${sanitize(WINGI_COMPANY_INFO.nameEn)}"`);
  lines.push(`HEADER,COMPANY_NAME_AR,"${sanitize(WINGI_COMPANY_INFO.nameAr)}"`);
  lines.push(`HEADER,TAX_REGISTRATION_NUMBER_TRN,${WINGI_COMPANY_INFO.trn}`);
  lines.push(`HEADER,JURISDICTION,Abu Dhabi & Al Ain - UAE`);
  lines.push(`HEADER,TAX_PERIOD_START,${formatDateTimeDDMMYYYY(periodStart)}`);
  lines.push(`HEADER,TAX_PERIOD_END,${formatDateTimeDDMMYYYY(periodEnd)}`);
  lines.push(`HEADER,CURRENCY,AED`);
  lines.push(`HEADER,STANDARD_VAT_RATE,5.00%`);
  lines.push('');

  // --- 2. GENERAL LEDGER SUMMARY ---
  lines.push('SECTION,METRIC_NAME,NET_AMOUNT_AED,VAT_AMOUNT_AED,GROSS_TOTAL_AED');
  lines.push(`GENERAL_LEDGER,STANDARD_RATED_SUPPLIES,${totalSuppliesNet.toFixed(2)},${totalSuppliesVat.toFixed(2)},${totalSuppliesGross.toFixed(2)}`);
  lines.push(`GENERAL_LEDGER,INPUT_TAX_PURCHASES,${totalPurchasesNet.toFixed(2)},${totalPurchasesVat.toFixed(2)},${(totalPurchasesNet + totalPurchasesVat).toFixed(2)}`);
  lines.push(`GENERAL_LEDGER,NET_VAT_PAYABLE,0.00,${(totalSuppliesVat - totalPurchasesVat).toFixed(2)},${(totalSuppliesVat - totalPurchasesVat).toFixed(2)}`);
  lines.push('');

  // --- 3. SUPPLY (SALES) LEDGER ---
  lines.push('SUPPLY_RECORD,CUSTOMER_NAME,CUSTOMER_TRN,INVOICE_NUMBER,INVOICE_DATE,LINE_DESCRIPTION,SUPPLY_TYPE,TAXABLE_VALUE_AED,VAT_RATE,VAT_AMOUNT_AED,GROSS_AMOUNT_AED,PAYMENT_STATUS');
  
  filteredSupplies.forEach((b, idx) => {
    const gross = Number(b.amountDue) || 0;
    const net = Math.round((gross / 1.05) * 100) / 100;
    const vat = Math.round((gross - net) * 100) / 100;
    const invNo = `WNG-INV-${b.billingPeriod?.replace(/\s+/g, '-') || '2026'}-${String(idx + 1).padStart(4, '0')}`;
    const invDate = formatDateTimeDDMMYYYY(b.paidDate || b.dueDate || b.createdAt || new Date());
    const customer = sanitize(b.clientName || 'Commercial Client');
    const desc = sanitize(b.notes || `Grease Traps Cleaning & Suction Service (${b.billingPeriod || 'Standard Month'})`);
    const status = b.status?.toUpperCase() || 'PAID';

    lines.push(`SUPPLY,"${customer}","","${invNo}",${invDate},"${desc}",Standard Rated (5%),${net.toFixed(2)},5%,${vat.toFixed(2)},${gross.toFixed(2)},${status}`);
  });
  lines.push('');

  // --- 4. PURCHASE (EXPENSES) LEDGER ---
  lines.push('PURCHASE_RECORD,SUPPLIER_NAME,SUPPLIER_TRN,BILL_NUMBER,BILL_DATE,EXPENSE_CATEGORY,PURCHASE_TYPE,TAXABLE_VALUE_AED,VAT_RATE,RECOVERABLE_VAT_AED,GROSS_AMOUNT_AED');

  filteredPurchases.forEach((e, idx) => {
    const gross = Number(e.totalAmount || e.price || 0);
    const net = Math.round((gross / 1.05) * 100) / 100;
    const vat = Math.round((gross - net) * 100) / 100;
    const billNo = e.id || `EXP-WNG-${String(idx + 1).padStart(4, '0')}`;
    const billDate = formatDateTimeDDMMYYYY(e.purchaseDate || e.createdAt || new Date());
    const supplier = sanitize(e.vendor || 'Approved Commercial Supplier');
    const category = sanitize(e.productName || e.category || 'Chemicals & Fleet Maintenance');

    lines.push(`PURCHASE,"${supplier}","${e.vendorTaxNumber || ''}","${billNo}",${billDate},"${category}",Standard Rated (5%),${net.toFixed(2)},5%,${vat.toFixed(2)},${gross.toFixed(2)}`);
  });

  return lines.join('\n');
}

/**
 * Generates the official UAE Federal Tax Authority (FTA) Tax Audit File in XML format (FAF v1.0.0 XML Schema)
 */
export function generateFafXml(
  billingRecords: BillingRecord[],
  expenses: ConsumableExpense[] = [],
  period?: FafAuditPeriod
): string {
  const today = new Date().toISOString().split('T')[0];
  const periodStart = period?.startDate || '2026-01-01';
  const periodEnd = period?.endDate || today;

  // Filter supplies within period
  const filteredSupplies = billingRecords.filter((b) => {
    const invDate = b.paidDate || b.dueDate || b.createdAt?.split('T')[0] || '';
    if (!invDate) return true;
    return invDate >= periodStart && invDate <= periodEnd;
  });

  // Filter purchases within period
  const filteredPurchases = expenses.filter((e) => {
    const expDate = e.purchaseDate || e.createdAt?.split('T')[0] || '';
    if (!expDate) return true;
    return expDate >= periodStart && expDate <= periodEnd;
  });

  let totalSuppliesNet = 0;
  let totalSuppliesVat = 0;
  let totalSuppliesGross = 0;

  filteredSupplies.forEach((b) => {
    const gross = Number(b.amountDue) || 0;
    const net = Math.round((gross / 1.05) * 100) / 100;
    const vat = Math.round((gross - net) * 100) / 100;
    totalSuppliesNet += net;
    totalSuppliesVat += vat;
    totalSuppliesGross += gross;
  });

  let totalPurchasesNet = 0;
  let totalPurchasesVat = 0;

  filteredPurchases.forEach((e) => {
    const gross = Number(e.totalAmount || e.price || 0);
    const net = Math.round((gross / 1.05) * 100) / 100;
    const vat = Math.round((gross - net) * 100) / 100;
    totalPurchasesNet += net;
    totalPurchasesVat += vat;
  });

  const escapeXml = (unsafe: string): string => {
    return unsafe
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  };

  const xmlParts: string[] = [];

  xmlParts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  xmlParts.push(`<AuditFile xmlns="urn:fta:gov:ae:faf:v1.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`);
  
  // Header
  xmlParts.push(`  <Header>`);
  xmlParts.push(`    <AuditFileCountry>AE</AuditFileCountry>`);
  xmlParts.push(`    <AuditFileVersion>1.0.0</AuditFileVersion>`);
  xmlParts.push(`    <AuditFileDateCreated>${formatDateTimeDDMMYYYY(new Date())}</AuditFileDateCreated>`);
  xmlParts.push(`    <TaxPeriodStartDate>${formatDateTimeDDMMYYYY(periodStart)}</TaxPeriodStartDate>`);
  xmlParts.push(`    <TaxPeriodEndDate>${formatDateTimeDDMMYYYY(periodEnd)}</TaxPeriodEndDate>`);
  xmlParts.push(`    <CurrencyCode>AED</CurrencyCode>`);
  xmlParts.push(`    <DefaultTaxRate>5.00</DefaultTaxRate>`);
  xmlParts.push(`  </Header>`);

  // Company Information
  xmlParts.push(`  <CompanyInfo>`);
  xmlParts.push(`    <RegistrationNumber>${WINGI_COMPANY_INFO.trn}</RegistrationNumber>`);
  xmlParts.push(`    <TaxRegistrationNumber>${WINGI_COMPANY_INFO.trn}</TaxRegistrationNumber>`);
  xmlParts.push(`    <CompanyNameEn>${escapeXml(WINGI_COMPANY_INFO.nameEn)}</CompanyNameEn>`);
  xmlParts.push(`    <CompanyNameAr>${escapeXml(WINGI_COMPANY_INFO.nameAr)}</CompanyNameAr>`);
  xmlParts.push(`    <LegalEntity>L.L.C - S.P.C</LegalEntity>`);
  xmlParts.push(`    <Address>`);
  xmlParts.push(`      <City>Al Ain</City>`);
  xmlParts.push(`      <Emirate>Abu Dhabi</Emirate>`);
  xmlParts.push(`      <Country>United Arab Emirates</Country>`);
  xmlParts.push(`    </Address>`);
  xmlParts.push(`    <Sector>Grease Traps Cleaning, Suction &amp; Waste Removal</Sector>`);
  xmlParts.push(`  </CompanyInfo>`);

  // General Ledger Rollup
  xmlParts.push(`  <GeneralLedgerSummary>`);
  xmlParts.push(`    <TotalStandardRatedSuppliesNet>${totalSuppliesNet.toFixed(2)}</TotalStandardRatedSuppliesNet>`);
  xmlParts.push(`    <TotalOutputTax>${totalSuppliesVat.toFixed(2)}</TotalOutputTax>`);
  xmlParts.push(`    <TotalStandardRatedSuppliesGross>${totalSuppliesGross.toFixed(2)}</TotalStandardRatedSuppliesGross>`);
  xmlParts.push(`    <TotalInputTaxPurchasesNet>${totalPurchasesNet.toFixed(2)}</TotalInputTaxPurchasesNet>`);
  xmlParts.push(`    <TotalInputTaxRecoverable>${totalPurchasesVat.toFixed(2)}</TotalInputTaxRecoverable>`);
  xmlParts.push(`    <NetVatPayable>${(totalSuppliesVat - totalPurchasesVat).toFixed(2)}</NetVatPayable>`);
  xmlParts.push(`  </GeneralLedgerSummary>`);

  // Supply Ledger (Sales)
  xmlParts.push(`  <SupplyLedger>`);
  filteredSupplies.forEach((b, idx) => {
    const gross = Number(b.amountDue) || 0;
    const net = Math.round((gross / 1.05) * 100) / 100;
    const vat = Math.round((gross - net) * 100) / 100;
    const invNo = `WNG-INV-${b.billingPeriod?.replace(/\s+/g, '-') || '2026'}-${String(idx + 1).padStart(4, '0')}`;
    const invDate = formatDateTimeDDMMYYYY(b.paidDate || b.dueDate || b.createdAt || new Date());
    const customer = escapeXml(b.clientName || 'Commercial Client');
    const desc = escapeXml(b.notes || `Grease Traps Cleaning & Suction Service (${b.billingPeriod || 'Standard Month'})`);

    xmlParts.push(`    <SupplyLineItem id="${b.id || idx + 1}">`);
    xmlParts.push(`      <InvoiceNumber>${escapeXml(invNo)}</InvoiceNumber>`);
    xmlParts.push(`      <InvoiceDate>${invDate}</InvoiceDate>`);
    xmlParts.push(`      <CustomerName>${customer}</CustomerName>`);
    xmlParts.push(`      <CustomerTRN></CustomerTRN>`);
    xmlParts.push(`      <LineDescription>${desc}</LineDescription>`);
    xmlParts.push(`      <SupplyType>Standard Rated 5%</SupplyType>`);
    xmlParts.push(`      <TaxableValue>${net.toFixed(2)}</TaxableValue>`);
    xmlParts.push(`      <TaxRate>5.00</TaxRate>`);
    xmlParts.push(`      <TaxAmount>${vat.toFixed(2)}</TaxAmount>`);
    xmlParts.push(`      <GrossAmount>${gross.toFixed(2)}</GrossAmount>`);
    xmlParts.push(`      <PaymentStatus>${escapeXml(b.status || 'paid')}</PaymentStatus>`);
    xmlParts.push(`    </SupplyLineItem>`);
  });
  xmlParts.push(`  </SupplyLedger>`);

  // Purchase Ledger (Expenses)
  xmlParts.push(`  <PurchaseLedger>`);
  filteredPurchases.forEach((e, idx) => {
    const gross = Number(e.totalAmount || e.price || 0);
    const net = Math.round((gross / 1.05) * 100) / 100;
    const vat = Math.round((gross - net) * 100) / 100;
    const billNo = escapeXml(e.id || `EXP-WNG-${String(idx + 1).padStart(4, '0')}`);
    const billDate = formatDateTimeDDMMYYYY(e.purchaseDate || e.createdAt || new Date());
    const supplier = escapeXml(e.vendor || 'Approved Commercial Supplier');
    const category = escapeXml(e.productName || e.category || 'Chemicals & Maintenance');

    xmlParts.push(`    <PurchaseLineItem id="${e.id || idx + 1}">`);
    xmlParts.push(`      <BillNumber>${billNo}</BillNumber>`);
    xmlParts.push(`      <BillDate>${billDate}</BillDate>`);
    xmlParts.push(`      <SupplierName>${supplier}</SupplierName>`);
    xmlParts.push(`      <SupplierTRN>${escapeXml(e.vendorTaxNumber || '')}</SupplierTRN>`);
    xmlParts.push(`      <ExpenseCategory>${category}</ExpenseCategory>`);
    xmlParts.push(`      <TaxableValue>${net.toFixed(2)}</TaxableValue>`);
    xmlParts.push(`      <TaxRate>5.00</TaxRate>`);
    xmlParts.push(`      <RecoverableTaxAmount>${vat.toFixed(2)}</RecoverableTaxAmount>`);
    xmlParts.push(`      <GrossAmount>${gross.toFixed(2)}</GrossAmount>`);
    xmlParts.push(`    </PurchaseLineItem>`);
  });
  xmlParts.push(`  </PurchaseLedger>`);

  xmlParts.push(`</AuditFile>`);

  return xmlParts.join('\n');
}

/**
 * Triggers client-side browser download for generated FTA file
 */
export function downloadFafFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8;` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

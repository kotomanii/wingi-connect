export type CleaningFrequency = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | '14' | '30' | '60' | '90' | (string & {});

export type ServiceType = 
  | 'GTC' 
  | 'GTC & MAINTENANCE' 
  | 'GTC & DRAINAIGE MAINTENANCE' 
  | 'DRAINAIGE MAINTENANCE' 
  | 'MAINTENANCE';

export type ContractStatus = 'active' | 'suspended' | 'expired' | 'completed' | 'pending';

export interface Client {
  id?: string;
  name: string;
  nameAr?: string; // Arabic name (sub)
  clientUniqueCode?: string; // Unique alphanumeric client code (e.g. "118")
  phone: string;
  email?: string;
  location: string;
  trapCapacity?: number;
  numberOfTraps?: number;
  trapLabels?: string[];
  frequency: CleaningFrequency | string;
  serviceType: ServiceType;
  duration: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  pricePerClean: number;
  status: ContractStatus;
  mostRecentVisit?: string; // YYYY-MM-DD (initial manual visit, gets auto-updated based on schedule history)
  notes?: string;
  createdAt?: string; // ISO string
  additionalPhones?: string[];
  phoneTitle?: string;
  additionalPhoneTitles?: string[];
  passcode?: string;
  latitude?: number;
  longitude?: number;
  paymentTiming?: 'prepaid' | 'postpaid';
  paymentType?: 'monthly' | 'every two months' | 'every three months' | 'every six months' | 'every year' | 'after each service';
  paymentDuePeriod?: string; // e.g. '1-5', '5-10', '10-15', '15-20', '20-25', '25-31' or custom
  paymentDueDayStart?: number; // 1 - 31
  paymentDueDayEnd?: number; // 1 - 31
  paymentNotes?: string; // Executive owner notes on payment schedule
  contractTerms?: string; // Markdown summary of analyzed contract terms
  contractFile?: string; // Base64 representation of the uploaded contract file
  contractFileName?: string; // Uploaded contract file name
  contractFileType?: string; // Uploaded contract file mime type
  contractChunksCount?: number; // Count of stored chunks if contract file is split
  contractIsAlreadySigned?: boolean; // If true, no e-signature required
  contractOMSignature?: string; // base64 representation of OM signature
  contractClientSignature?: string; // base64 representation of Client signature
  contractOMSigneeName?: string;
  contractClientSigneeName?: string;
  contractSignedAt?: string; // ISO string
  isFranchise?: boolean;
  franchiseName?: string;
  franchiseId?: string; // Unified account ID for client portal login of all branches of this franchise
  branchName?: string;  // Specific branch name
  billingResponsible?: 'franchise_level' | 'branch_level'; // paid-by-one (franchise level) or paid-separately (branch level)
  technicianCost?: number;
  fuelCost?: number;
  materialCost?: number;
  timeCost?: number;
  profit?: number;
  tradeLicense?: string;
  contractType?: string;
  paysVat?: boolean; // True if customer pays VAT (5% TRN shown), False if exempt/non-VAT customer (TRN hidden)
  vatNumber?: string; // Optional client-side VAT registration number
  // Upfront / Advance Multi-Month Payment Tracking
  lastPaymentDate?: string; // YYYY-MM-DD
  lastPaymentAmount?: number; // Total amount paid in the most recent payment
  lastPaymentCoveredMonths?: number; // Number of months paid for upfront (e.g. 2, 3, 6, 12 months)
  paidThroughDate?: string; // YYYY-MM-DD end of the covered prepaid duration
  lastPaymentMethod?: string; // 'bank_transfer' | 'cheque' | 'cash' | 'card'
  lastPaymentReference?: string; // Receipt / Cheque / Transfer reference number
  isPrepaidUpfront?: boolean; // If currently within an active prepaid upfront period
  monthlyAmountExclTax?: number; // Full monthly agreed amount before 5% UAE VAT
  monthlyAmountInclTax?: number; // Full monthly agreed amount including 5% UAE VAT
  monthlyAmountTyped?: number; // Exact amount entered by the user
  monthlyAmountTaxType?: 'tax_excluded' | 'tax_included'; // Specifies whether the typed amount includes or excludes UAE VAT
  preferredLanguage?: 'en' | 'ar'; // Default portal interface language when signing into Client Portal
}

export type ServiceLogStatus = 'done' | 'cancelled' | 'rescheduled';

export interface OffDay {
  id?: string;
  date: string; // YYYY-MM-DD
  reason: string;
  createdAt?: string;
}

export interface ServiceLog {
  id?: string;
  clientId: string;
  clientName: string;
  locationName?: string;
  originalDate: string; // YYYY-MM-DD original scheduled date
  status: ServiceLogStatus;
  rescheduledDate?: string; // YYYY-MM-DD if status === 'rescheduled'
  timeIn?: string; // e.g. "08:30"
  timeOut?: string; // e.g. "10:45"
  beforePicture?: string; // Base64 of proof photograph
  afterPicture?: string; // Base64 of proof photograph
  beforeMedia?: string[]; // Multiple base64 images/videos
  afterMedia?: string[]; // Multiple base64 images/videos
  beforeMediaMeta?: VisitMediaMeta[]; // Metadata including timestamp and grease trap tag per beforeMedia item
  afterMediaMeta?: VisitMediaMeta[]; // Metadata including timestamp and grease trap tag per afterMedia item
  comments?: string;
  updatedAt?: string; // ISO string
  clientSignature?: string; // Base64 signature image data
  clientSigneeName?: string; // Name of client representative who signed
  signedAt?: string; // ISO timestamp
  isSigned?: boolean; // True if signed by client, false if unsigned
  unsignedReasonCategory?: string; // Reason category e.g. "Client is not available at the location"
  unsignedReasonDetails?: string; // Custom typed explanation
  isSynthesized?: boolean; // Synthesized / auto-generated log
  isOfflineQueued?: boolean; // Offline queued log
  // Issue Notification & Reporting
  hasIssue?: boolean;
  issueTypes?: string[]; // e.g. 'BLOCKAGE ON MAIN DRAINAGE', 'DAMAGED GREASE TRAP', 'BLOCKAGE ON GREASE TRAP', etc.
  issueSeverity?: 'low' | 'medium' | 'high' | 'critical';
  issueDetails?: string;
  notifyManagement?: boolean;
  notifyClient?: boolean;
  damagePhotos?: string[]; // Multiple base64 or URL photos of damage/issues detected during the visit
  damageMediaMeta?: VisitMediaMeta[];
  serviceRequestId?: string;
  assignedVehicleId?: string;
  assignedVehiclePlate?: string;
  assignedDriverName?: string;
}

export interface VisitMediaMeta {
  time12: string;
  time24: string;
  fileName: string;
  fullDateTime: string;
  trapNumber?: number;
  trapLabel?: string;
}

export interface EmployeeChatMessage {
  id?: string;
  channelId: string; // 'general' | 'operations' | 'management' | 'dm_${userId1}_${userId2}'
  senderId: string;
  senderName: string;
  senderRole: UserRole | 'client';
  senderAvatarColor?: string;
  senderPhoto?: string;
  content: string;
  timestamp: string; // ISO string
  mediaUrl?: string; // photo/file attachment
  mediaName?: string;
  mediaType?: 'image' | 'file';
  tag?: 'urgent' | 'completed' | 'info' | 'en_route';
  recipientId?: string; // For 1-on-1 direct messages
  recipientName?: string;
  groupId?: string; // For WhatsApp-like team group chats
  groupName?: string;
  isBroadcast?: boolean;
  broadcastAudience?: 'all_employees' | 'all_clients' | 'selected_contacts';
  broadcastPriority?: 'normal' | 'urgent' | 'announcement';
  broadcastTitle?: string;
  recipientIds?: string[];
}

export interface ChatGroup {
  id: string; // e.g. 'group_123456'
  name: string;
  nameAr?: string;
  description?: string;
  avatarColor?: string;
  avatarEmoji?: string;
  createdBy: string;
  createdByName: string;
  createdAt: string; // ISO string
  memberIds: string[]; // employee ids / emails
  memberNames: string[];
  lastMessage?: string;
  lastMessageTime?: string;
  lastMessageSender?: string;
}

export interface BroadcastRecord {
  id?: string;
  title: string;
  titleAr?: string;
  message: string;
  messageAr?: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  audienceType: 'all_employees' | 'all_clients' | 'selected_contacts';
  recipientTarget: 'all' | 'clients' | 'employees' | 'custom';
  recipientIds?: string[];
  recipientNames?: string[];
  priority: 'normal' | 'urgent' | 'announcement';
  timestamp: string; // ISO
  createdAt?: string;
  mediaUrl?: string;
  status?: 'delivered' | 'sending';
}

export type ServiceRequestPriority = 'regular' | 'urgent' | 'emergency';
export type ServiceRequestStatus = 'pending' | 'booked' | 'scheduled' | 'in-progress' | 'en-route' | 'completed' | 'rejected' | 'cancelled';

export interface ServiceRequest {
  id?: string;
  clientId: string;
  clientName: string;
  branchName?: string;
  location?: string;
  serviceType: string;
  priority: ServiceRequestPriority;
  preferredDate: string; // YYYY-MM-DD
  preferredTimeSlot?: string;
  contactPerson?: string;
  contactPhone?: string;
  notes?: string;
  status: ServiceRequestStatus;
  createdAt: string; // ISO string
  updatedAt?: string;
  adminNotes?: string;
  requestNumber?: string;
  isNewClient?: boolean;
  rejectionReason?: string;
  rejectionDate?: string;
  assignedTechnician?: string;
  assignedVehicle?: string;
  trapCapacity?: string;
  linkedServiceLogId?: string;
  completedAt?: string;
  quotedPrice?: number;
  isPaidService?: boolean;
  pricedAt?: string;
  pricedBy?: string;
  pricingNote?: string;
  priceNotificationSentAt?: string;
  addedToInvoiceId?: string;
  addedToInvoiceRef?: string;
  billedOnNextInvoiceAt?: string;
}

export type BillingStatus = 'paid' | 'unpaid' | 'late';

export interface BillingRecord {
  id?: string;
  clientId: string;
  clientName: string;
  amountDue: number;
  amountPaid: number;
  dueDate: string; // YYYY-MM-DD
  paidDate?: string; // YYYY-MM-DD
  status: BillingStatus;
  paymentType?: 'prepaid' | 'postpaid'; // Prepard or Postpaid indicator
  billingPeriod: string; // e.g. "June 2026"
  notes?: string;
  paysVat?: boolean; // If true, invoice is subject to VAT and TRN is shown
  vatAmount?: number; // Calculated VAT portion
  createdAt?: string; // ISO string
  isArchived?: boolean; // Set automatically when paid invoices belong to ended billing periods
  archivedAt?: string; // ISO string timestamp when archived
  
  // Field collection tracking
  dispatchedToCollector?: string; // Collector name / driver name
  dispatchedAt?: string; // ISO timestamp when handed over for field collection
  collectionMethod?: 'cash' | 'cheque' | 'card' | 'bank_transfer';
  collectorNotes?: string;
  collectionReceiptRef?: string;
  collectionSettledAt?: string;

  // Invoice Signatures (Digital or Physical)
  clientSignature?: string; // Base64 data URL
  clientSignerName?: string;
  clientSignedAt?: string;
  issuerSignature?: string; // Base64 data URL for Wingi / Accountant / Collector
  issuerSignerName?: string;
  issuerSignedAt?: string;
  signatureType?: 'digital' | 'physical'; // User preference for invoice

  // Extra Service Invoicing (Out-of-contract ad-hoc services)
  isExtraServiceInvoice?: boolean;
  extraServiceName?: string;
  extraServiceDate?: string;
  extraServiceTime?: string;
  extraServiceId?: string;
  netAmountExclTax?: number;

  // Non-registered / Ad-hoc Client Invoice fields
  isUnregisteredClient?: boolean; // True for clients with no contract / not in client register
  clientLocation?: string; // Address / Location of the unregistered client
  clientPhone?: string; // Phone number / WhatsApp
  clientTrn?: string; // Client TRN (optional)
  serviceName?: string; // Service Name (e.g. "Grease Trap Cleaning & Waste Removal")
  serviceDescription?: string; // Service information / description
  serviceDate?: string; // Date of service (YYYY-MM-DD)
  invoiceDate?: string; // Date of invoice (YYYY-MM-DD)
  isTaxIncluded?: boolean; // True: Price includes 5% VAT; False: Tax excluded / exempt
  unitPrice?: number; // Base price
  totalAmountExclVat?: number; // Net amount excluding VAT
  showCompanyTrn?: boolean; // If tax excluded, must be false (don't show our company TRN)

  // Consolidated Franchise Parent-Company Invoicing
  isFranchiseInvoice?: boolean;
  franchiseId?: string;
  franchiseName?: string; // Parent company / franchise group name
  franchiseBranches?: FranchiseInvoiceBranchItem[]; // Itemized branch breakdown for the Tax Invoice
  paidBranchIds?: string[]; // Individual franchise branch IDs settled independently via branch portals

  // Detailed Line Items & Rollover / Extra Visit Tracking
  lineItems?: InvoiceLineItem[];
  carriedForwardAmount?: number; // Total previous unpaid/partial balance rolled into this invoice (no VAT re-charged)
  carriedForwardFromInvoiceIds?: string[];
  extraChargesTotal?: number; // Total extra / emergency visit charges included on this invoice (incl. VAT if applicable)
  includedExtraServiceIds?: string[];
  includedServiceRequestIds?: string[];
  carriedForwardToInvoiceId?: string; // Set on an older partially paid invoice once its balance is rolled to the next invoice
  carriedForwardToInvoiceRef?: string;
  carriedForwardAt?: string;
  partialPaymentReason?: string; // Reason / remark when client paid part of the bill

  // Chronological Audit & History Log for this invoice
  history?: InvoiceHistoryEntry[];
}

export interface InvoiceLineItem {
  id?: string;
  type: 'base_service' | 'outstanding_balance' | 'extra_visit' | 'emergency_visit' | 'adjustment';
  description: string;
  descriptionAr?: string;
  reason?: string;
  referenceId?: string;
  referenceLabel?: string;
  serviceDate?: string;
  quantity?: number;
  unitPrice?: number;
  netAmountExclVat: number;
  vatAmount: number;
  totalAmountInclVat: number;
  vatRate?: number;
  isVatApplicable?: boolean;
}

export interface FranchiseInvoiceBranchItem {
  clientId: string;
  branchName: string;
  clientName: string;
  nameAr?: string;
  location?: string;
  phone?: string;
  vatNumber?: string; // Branch/unit Tax Registration Number (if applicable)
  serviceType: string;
  frequency: string;
  billingPeriod?: string;
  visitsCount?: number;
  unitPrice?: number;
  netAmountExclVat: number;
  vatAmount: number;
  totalAmountInclVat: number;
  serviceDescription?: string;
}

export type InvoiceHistoryAction = 
  | 'created' 
  | 'updated' 
  | 'payment_recorded' 
  | 'status_changed' 
  | 'dispatched' 
  | 'settled' 
  | 'printed' 
  | 'shared' 
  | 'signed' 
  | 'archived' 
  | 'restored' 
  | 'deleted';

export interface InvoiceHistoryEntry {
  id?: string;
  invoiceId: string;
  invoiceRef: string;
  clientName: string;
  clientId: string;
  isUnregisteredClient?: boolean;
  action: InvoiceHistoryAction;
  actionTitle: string;
  actionTitleAr: string;
  details: string;
  detailsAr?: string;
  amountDue?: number;
  amountPaid?: number;
  paymentMethod?: string;
  billingPeriod?: string;
  serviceName?: string;
  performedBy?: string;
  timestamp: string; // ISO string
  snapshot?: Partial<BillingRecord>;
}

export interface ExtraService {
  id?: string;
  clientId: string;
  clientName: string;
  serviceName: string; // e.g. "Emergency Suction", "Drainage Line Jetting & Descaling"
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  priceExclTax: number; // AED (Tax excluded)
  vatRate?: number; // 0.05
  vatAmount: number; // AED (Calculated 5% tax)
  totalPrice: number; // AED (Price + 5% VAT)
  notes?: string;
  invoiceId?: string; // Linked BillingRecord ID
  invoiceRef?: string; // Linked invoice reference number
  invoiceIssued?: boolean;
  status: 'pending' | 'invoiced' | 'paid' | 'completed';
  createdAt?: string; // ISO string
  createdBy?: string;
}

export type UserRole = 'owner' | 'manager' | 'accountant' | 'hr' | 'technician' | 'it' | 'admin' | 'sales' | 'operator' | (string & {});

export interface UserProfile {
  id: string;
  name: string;
  role: UserRole;
  email: string;
  phone?: string;
  avatarColor: string;
  passcode?: string; // Customizable dynamic PIN code for dynamic auth
  password?: string;
  photo?: string; // Base64 or image URL profile photo
  firebaseUid?: string; // Linked Firebase Auth UID (Google / Apple)
  authProvider?: 'google' | 'apple' | 'password';
  linkedGoogleUid?: string;
  linkedGoogleEmail?: string;
  linkedAppleUid?: string;
  linkedAppleEmail?: string;
  monthlySalary?: number;
  salaryPayDay?: number; // Day of month (1-31)
  salaryActive?: boolean;
  salaryNotes?: string;
}

export interface PendingSignup {
  id?: string;
  name: string;
  email: string;
  role: UserRole;
  passcode: string;
  avatarColor: string;
  status: 'pending' | 'approved' | 'declined';
  requestedAt: string; // ISO string
  otp?: string;
}

export interface ConsumableExpense {
  id?: string;
  productName: string;
  quantity: number;
  price: number; // Unit price (VAT excluded)
  totalAmount: number; // Total amount (VAT excluded)
  vatAmount?: number; // VAT tax amount (0 if no VAT / exempt)
  totalPrice?: number; // Total price (VAT included)
  vendor?: string;
  vendorTaxNumber?: string;
  category: 'Cleaning Supplies' | 'PPE & Safety' | 'Equipment Maintenance' | 'Fuel' | 'Vehicle Care' | 'Office Supplies' | 'Others';
  purchaseDate: string; // YYYY-MM-DD
  invoiceFile: string; // Base64 representation of attached image or PDF
  invoiceFileName?: string;
  invoiceFileType?: string;
  submittedBy: string; // user name
  submittedById: string; // user UID
  submittedByRole: UserRole;
  notes?: string;
  createdAt?: string; // ISO string
}

export type WhatsAppTemplateType =
  | 'welcome_portal'
  | 'portal_guide'
  | 'portal_credentials'
  | 'quality_feedback'
  | 'service_completed'
  | 'service_rescheduled'
  | 'service_cancelled'
  | 'emergency_approved'
  | 'price_change'
  | 'contract_cancellation'
  | 'contract_renewal'
  | 'upcoming_payment'
  | 'outstanding_bill'
  | 'overdue_bill_alert'
  | 'upcoming_visit'
  | 'custom_message'
  // Legacy compatibility fallbacks
  | 'service_scheduled'
  | 'onboarding'
  | 'payment_reminder'
  | 'portal_instructions'
  | 'portal_direct_link'
  | 'feedback_request'
  | 'compliance_alert'
  | 'custom';

export interface WhatsAppLog {
  id?: string;
  clientId: string;
  clientName: string;
  phone: string;
  templateType: WhatsAppTemplateType;
  messageText: string;
  sentAt: string; // ISO string
  sentBy: string; // User's name
  status: 'sent' | 'failed' | 'simulated';
  language?: 'en' | 'ar';
}

export interface LeadActionHistoryEntry {
  action: string;
  actionAr?: string;
  performedByName: string;
  performedById?: string;
  performedByRole?: string;
  timestamp: string;
  details?: string;
}

export interface Lead {
  id?: string;
  companyName: string;
  contactPerson: string;
  phone: string;
  location: string;
  numBranches: number;
  estimatedValue: number;
  source: string;
  status: 'new' | 'contacted' | 'meeting_scheduled' | 'quotation_sent' | 'negotiation' | 'won' | 'lost';
  lastContact: string;
  nextAction: string;
  salesPerson: string;
  registeredByName?: string;
  registeredById?: string;
  registeredByRole?: string;
  actionHistory?: LeadActionHistoryEntry[];
  createdAt?: string;
  notes?: string;
  lostReason?: string;
  quotationDetails?: {
    branches: number;
    serviceFrequency: string;
    price: number;
    vat: number;
    terms: string;
    contractDuration: string;
    sentAt: string;
    sentBy?: string;
  };
}

export interface LeadActivity {
  id?: string;
  leadId: string;
  companyName: string;
  date: string;
  type: 'Call' | 'Visit' | 'WhatsApp' | 'Email' | 'Meeting' | 'Stage Change' | 'Quotation' | 'Lead Registered';
  notes: string;
  nextFollowUp?: string;
  createdAt?: string;
  createdBy: string;
  performedByName?: string;
  performedById?: string;
  performedByRole?: string;
}

export interface SalesSetting {
  id?: string;
  monthlyTarget: number;
  averageContractValue: number;
  updatedAt?: string;
}

export interface TranscriptLine {
  id: string;
  speaker: 'salesperson' | 'client';
  speakerName: string;
  text: string;
  timestamp: string; // HH:MM:SS
  language?: 'ar' | 'en';
}

export interface SalesCallSession {
  id?: string;
  leadId?: string;
  companyName: string;
  contactPerson: string;
  phone: string;
  salesperson: string;
  date: string; // ISO string or YYYY-MM-DD
  durationSeconds: number;
  callType: 'real_call' | 'ai_simulation';
  recordingData?: string; // base64 or object URL string
  transcript: TranscriptLine[];
  winProbability: number; // 0 - 100
  probabilityTier: 'Very High' | 'High' | 'Moderate' | 'Low' | 'Critical Risk';
  winDrivers: string[];
  dealRisks: string[];
  executiveSummary: string;
  agreedPoints: string[];
  unresolvedObjections: string[];
  nextSteps: string[];
  suggestedFollowUpEmailAr?: string;
  suggestedFollowUpEmailEn?: string;
  suggestedFollowUpWhatsAppAr?: string;
  suggestedFollowUpWhatsAppEn?: string;
  recommendedDealStage?: 'new' | 'contacted' | 'meeting_scheduled' | 'quotation_sent' | 'negotiation' | 'won' | 'lost';
  recommendedDealValue?: number;
  createdAt?: string;
}

export interface InventoryItem {
  id?: string;
  name: string;
  arabicName?: string;
  category: string;
  quantity: number;
  unit: string;
  estimatedLifespan: string;
  minThreshold: number;
  lastRestocked?: string;
  updatedBy?: string;
  notes?: string;
  createdAt?: string;
}

export type TemplateType = 'invoice' | 'contract';

export interface DocumentTemplate {
  id?: string;
  title: string;
  type: TemplateType;
  category: string;
  description: string;
  variables: string[];
  content: string;
  paymentTerms?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string;
  isDefault?: boolean;
  language?: 'en' | 'ar' | 'both';
}

export interface ClientFeedback {
  id?: string;
  clientId: string;
  clientName: string;
  rating: number; // 1 to 5
  serviceType?: string;
  tags?: string[];
  comments: string;
  requestCallback?: boolean;
  createdAt?: string;
}

export interface ClientReport {
  id?: string;
  clientId: string;
  clientName: string;
  issueCategory: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  description: string;
  photoUrl?: string;
  contactPhone?: string;
  location?: string;
  status: 'open' | 'investigating' | 'resolved';
  createdAt?: string;
}

export interface QrScanLog {
  id?: string;
  clientId: string;
  clientName: string;
  branchName?: string;
  clientLocation?: string;
  certificateId?: string;
  serviceDate?: string;
  scannedAt: string; // ISO string
  deviceType: string; // e.g. "Apple iPhone", "Samsung Galaxy / Android", "Macintosh", "Windows PC"
  deviceModel: string; // Detailed model string
  browser: string; // e.g. "Safari Mobile", "Chrome", "Edge"
  userAgent: string;
  screenResolution: string; // e.g. "393x852"
  platform: 'mobile' | 'tablet' | 'desktop';
  locationInfo: {
    latitude?: number;
    longitude?: number;
    accuracy?: number;
    approxLocation?: string;
    timezone: string;
    locale: string;
  };
  ipAddress?: string;
  inspectorType?: string;
  verifiedStatus: 'valid' | 'pending' | 'revoked';
}

export interface ClientActivityLog {
  id?: string;
  clientId: string;
  clientName: string;
  action: 'login' | 'logout' | 'qr_scan' | 'view_certificate' | 'download_pdf' | 'request_service' | 'signed_document' | 'viewed_photos' | 'updated_profile' | 'other';
  actionTitle: string;
  actionDetails: string;
  timestamp: string; // ISO string
  deviceInfo?: {
    deviceType: string;
    browser: string;
    platform: string;
    userAgent?: string;
  };
  location?: string;
}

export interface ClientSessionPresence {
  id?: string;
  clientId: string;
  clientName: string;
  branchName?: string;
  location?: string;
  loginAt?: string; // ISO string
  logoutAt?: string; // ISO string
  loginTime?: string; // formatted or ISO
  offlineTime?: string; // formatted or ISO
  lastActive: string; // ISO string
  status: 'online' | 'idle' | 'offline';
  currentActivity?: string;
  deviceType?: string;
  deviceModel?: string;
  browser?: string;
  ipAddress?: string;
  approxLocation?: string;
  totalScansCount?: number;
  lastScannedAt?: string;
}

export interface PortalLoginAttempt {
  id?: string;
  timestamp: string; // ISO string
  ipAddress: string;
  loginMethod: 'unique_link' | 'credentials';
  identifierAttempted: string;
  matchedClientId?: string;
  clientName?: string;
  status: 'SUCCESS' | 'FAILED';
  failureReason?: string;
  deviceInfo: {
    deviceType: string;
    deviceModel: string;
    browser: string;
    platform: string;
    userAgent: string;
  };
}

export interface CustomRoleDefinition {
  id: string;
  name: string;
  description?: string;
  allowedTabs: string[];
}

export type ExpenseCategory =
  | 'wifi_telecom'
  | 'utilities'
  | 'fleet_fuel'
  | 'equipment_tools'
  | 'cleaning_chemicals'
  | 'staff_payroll'
  | 'office_rent'
  | 'government_permits'
  | 'maintenance_repairs'
  | 'miscellaneous';

export interface ClientAllocation {
  id?: string;
  clientId: string;
  clientName: string;
  clientCode?: string;
  category: ExpenseCategory | string;
  targetPurpose: string; // e.g., "WiFi / Internet Bill (Etisalat)", "Fuel Allowance for Van 3"
  allocatedAmount: number; // in AED
  actualExpenseAmount?: number; // actual bill paid
  billingMonth: string; // e.g., "September 2026"
  status: 'planned' | 'paid' | 'pending' | 'over_budget';
  dueDate?: string; // YYYY-MM-DD
  paidDate?: string; // YYYY-MM-DD
  receiptNumber?: string;
  notes?: string;
  assignedBy?: string;
  createdAt: string; // ISO string
  updatedAt?: string;
}

export interface IncomeExpenseBudgetSummary {
  clientId: string;
  clientName: string;
  monthlyRevenue: number;
  allocatedExpenses: number;
  netProfit: number;
  allocationsCount: number;
}

export type TabAccessDurationType = 'temporary' | 'permanent';

export interface TabAccessGrant {
  id?: string;
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  employeeRole: UserRole | string;
  tab: string; // e.g. 'expenses', 'accounting', 'contracts', etc.
  tabLabel: string; // e.g. 'Stock & Expenses'
  accessType: TabAccessDurationType;
  durationDays?: number; // e.g. 10
  grantedAt: string; // ISO string
  expiresAt?: string | null; // ISO string for temporary access, null for permanent
  status: 'active' | 'revoked' | 'expired';
  grantedBy: string; // IT admin name
  grantedById?: string;
  reason?: string;
  createdAt?: string;
  revokedAt?: string;
  revokedBy?: string;
}

export interface EmployeeTabPermissionRule {
  tab: string; // Operations hub tab id e.g. 'expenses'
  status: 'unlocked' | 'locked';
  accessType?: 'permanent' | 'temporary';
  durationDays?: number;
  expiresAt?: string | null;
  grantedAt?: string;
  reason?: string;
}

export interface EmployeeTabPermissionsProfile {
  id?: string;
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  employeeRole: string;
  permissions: Record<string, EmployeeTabPermissionRule>; // keyed by tabId e.g. { expenses: { status: 'unlocked', accessType: 'temporary', durationDays: 10, expiresAt: '...' } }
  updatedAt: string;
  updatedBy: string;
}

export interface FleetVehicle {
  id?: string;
  plateNumber: string;
  name: string;
  type?: string;
  capacityLiters?: number;
  assignedDriverId?: string;
  assignedDriverName?: string;
  assignedDriverPhone?: string;
  status: 'active' | 'maintenance' | 'retired';
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface DailyTripRoute {
  id?: string;
  date: string;
  orderIds: string[];
  addedIds: string[];
  removedIds: string[];
  assignedVehicleId?: string;
  assignedVehiclePlate?: string;
  assignedVehicleName?: string;
  assignedDriverId?: string;
  assignedDriverName?: string;
  notes?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type DailyTaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export type DailyTaskCategory =
  | 'operations'
  | 'clients'
  | 'finance'
  | 'records'
  | 'admin'
  | 'general';

export interface DailyTask {
  id?: string;
  title: string;
  notes?: string;
  category: DailyTaskCategory;
  priority: DailyTaskPriority;
  status: 'pending' | 'completed';
  dueDate: string; // YYYY-MM-DD
  dueTime?: string; // HH:mm (optional)
  recurringDaily?: boolean;
  assignedToId?: string;
  assignedToName?: string;
  createdById?: string;
  createdByName?: string;
  notifyOffApp?: boolean;
  lastNotifiedAt?: string;
  completedAt?: string;
  completedBy?: string;
  createdAt: string; // ISO string
  updatedAt?: string; // ISO string
}

export type ObligationCategory =
  | 'rent'
  | 'visas_pro'
  | 'trade_license'
  | 'vehicle_insurance'
  | 'vehicle_registration'
  | 'loan_installment'
  | 'equipment'
  | 'utilities_telecom'
  | 'taxes_vat'
  | 'maintenance'
  | 'salaries_bonus'
  | 'other';

export type ObligationRecurrence = 'once' | 'monthly' | 'quarterly' | 'semi_annual' | 'annual';
export type ObligationPriority = 'critical' | 'high' | 'medium' | 'low';
export type ObligationStatus = 'planned' | 'funded' | 'paid';

export interface FinancialObligation {
  id?: string;
  title: string;
  category: ObligationCategory;
  amount: number;
  savedAmount?: number;
  dueDate: string; // YYYY-MM-DD
  recurrence: ObligationRecurrence;
  priority: ObligationPriority;
  status: ObligationStatus;
  notes?: string;
  reminderEnabled?: boolean;
  reminderEmail?: string;
  lastReminderSlotKey?: string;
  lastReminderSentAt?: string;
  createdBy?: string;
  createdById?: string;
  createdAt: string; // ISO string
  updatedAt?: string; // ISO string
}


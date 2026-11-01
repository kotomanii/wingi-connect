# Implementation Plan: WhatsApp Center Restructure (16 Templates) & Accounting Desk Batch Dispatch Period Filter

This plan outlines the removal of the automated notification engine card, the complete restructuring of the WhatsApp Center message templates into 16 categorized templates (in English and Arabic) ending with the mandatory Wingi signature, and the addition of a billing period scope selector (All, ranges like 1–5, or specific cycles) when dispatching batches to collectors in the Accounting Desk.

---

## 1. Overview of Changes

### A. WhatsApp Center (`src/components/WhatsAppCenter.tsx` & `src/types.ts`)
1. **Remove Unused Box**: Remove the section titled `Automated WhatsApp Notification Engine (Pre-Inspection & Service Alerts)` (lines 614–757) and its corresponding background batch trigger methods.
2. **Standardized 16-Template Engine**:
   - Every template strictly concludes with the user's required closing signature:
     - **English**:
       ```
       Thank you for choosing Wingi.

       Wingi Team.
       ```
     - **Arabic**:
       ```
       شكراً لاختياركم وينجي.

       فريق وينجي.
       ```
   - Restructure `templateType` in `WhatsAppCenter.tsx` and `src/types.ts` to strictly follow the requested 16 message types in order:
     1. `welcome_portal` (1. Welcome portal note)
     2. `portal_guide` (2. portal guide)
     3. `portal_credentials` (3. portal credentials)
     4. `quality_feedback` (4. service quality feedback)
     5. `service_completed` (5. Service completed)
     6. `service_rescheduled` (6. Service rescheduled)
     7. `service_cancelled` (7. Service cancelled)
     8. `emergency_approved` (8. emergency service approved)
     9. `price_change` (9. change on prices)
     10. `contract_cancellation` (10. contract cancellation notice)
     11. `contract_renewal` (11. Contract renewal notice)
     12. `upcoming_payment` (12. upcoming payment)
     13. `outstanding_bill` (13. outstanding bill)
     14. `overdue_bill_alert` (14. overdue bill alert)
     15. `upcoming_visit` (15. Upcoming visit)
     16. `custom_message` (16. custom manual message)
   - Dynamic variable interpolation for each template (Client Name, Branch, Portal Link, Passcode, Amount, Invoice ID, Due Date, Scheduled Date).
   - High-contrast bilingual switch (`English` / `العربية`).

### B. Accounting Desk: Collector Batch Dispatch Period Selection (`src/components/CollectingTeamExporter.tsx`)
1. In the **Dispatch Bills to Collector** modal (`showDispatchModal`):
   - Add a **Billing Period Selector** with 3 intuitive modes:
     - **All Billing Periods** (Dispatches all selected/pending bills regardless of period).
     - **Period Range Filter (e.g. Periods 1 to 5, 6 to 10, or custom start-end)**: Allows setting a range or cycle sequence.
     - **Select Specific Periods / Checkboxes**: Checkbox list of distinct periods detected in the ledger (e.g., *May 2026*, *April 2026*, *Period 1*, *Period 2*, etc.) with "Select All" and "Clear" helpers.
   - **Live Batch Impact Preview**: Displays the exact bill count and total amount to be dispatched under the chosen period criteria before the user confirms.
   - Updates Firestore records for only the bills meeting the collector and period criteria.

---

## 2. Review of the 16 Proposed Message Templates

Below are the drafted message templates in both English and Arabic. Every message is designed for professional B2B grease trap and environmental compliance communication in the UAE, and ends with the exact requested signature.

---

### 1. Welcome Portal Note
- **English**:
  ```text
  🌟 Welcome to Wingi Connect Client Portal!
  Dear [Client Name],

  Welcome to Wingi! We are pleased to provide you with 24/7 access to your dedicated digital client portal. You can view all your trap maintenance records, download municipality-approved compliance certificates, inspect before/after service photos, and review billing statements in one place.

  Access your portal directly:
  🔗 [Portal Link]

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  🌟 مرحباً بكم في بوابة عملاء وينجي كونكت!
  عزيزنا [Client Name]،

  أهلاً وسهلاً بكم في وينجي! يسعدنا تزويدكم بإمكانية الوصول المباشر على مدار الساعة لبوابتكم الرقمية لمتابعة صيانة مصائد الشحوم، تحميل شهادات الامتثال المعتمدة لبلدية العين، معاينة صور الخدمة قبل وبعد الشفط، والاطلاع على الفواتير والسجلات:

  رابط بوابتكم المباشر:
  🔗 [Portal Link]

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 2. Portal Guide
- **English**:
  ```text
  📖 Quick Guide: How to Use Your Wingi Portal
  Dear [Client Name],

  Here is a quick guide to getting the most out of your Wingi Connect portal:
  1. Open your direct portal link: [Portal Link]
  2. Enter your secure 4-digit PIN: [Passcode]
  3. Under "Service History", download PDF certificates and inspect HD photo logs for food control inspectors.
  4. Under "Financials", view your statement of accounts and settled receipts.

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  📖 دليل الاستخدام السريع لبوابة وينجي
  عزيزنا [Client Name]،

  إليكم دليلاً مبسطاً لكيفية الاستفادة من بوابتكم الإلكترونية:
  1. افتح الرابط المباشر لبوابتكم: [Portal Link]
  2. أدخل رمز المرور السري الخاص بكم: [Passcode]
  3. من تبويب "سجل الخدمة"، يمكنكم تحميل شهادات الامتثال الرسمية ومعاينة صور الصيانة لمفتشي الرقابة الغذائية.
  4. من تبويب "الحسابات"، يمكنكم مراجعة كشوفات الحساب والفواتير المسددة.

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 3. Portal Credentials
- **English**:
  ```text
  🔐 Your Wingi Portal Access Credentials
  Dear [Client Name],

  Below are your official access credentials for your facility's grease trap compliance portal:
  • Facility / Branch: [Location]
  • Client ID: [Client ID]
  • Secure Access PIN: [Passcode]
  • Portal URL: [Portal Link]

  Please keep your credentials secure. You may share this link with your branch supervisor or store manager.

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  🔐 بيانات تسجيل الدخول لبوابة وينجي
  عزيزنا [Client Name]،

  فيما يلي بيانات الدخول الرسمية المعتمدة لبوابة منشأتكم لمتابعة صيانة مصيدة الشحوم والامتثال البيئي:
  • المنشأة / الفرع: [Location]
  • معرف العميل (ID): [Client ID]
  • رمز الدخول السري (PIN): [Passcode]
  • رابط البوابة: [Portal Link]

  يرجى الاحتفاظ بهذه البيانات، ويمكنكم مشاركتها مع مدير الفرع أو مشرف المنشأة عند زيارة مفتشي البلدية.

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 4. Service Quality Feedback
- **English**:
  ```text
  ⭐ How Was Our Service? We Value Your Feedback
  Dear [Client Name],

  Our technical team recently serviced the grease traps at [Location]. Your satisfaction and compliance are our top priorities.

  Please take 15 seconds to rate the quality of our service and share any comments:
  🔗 [Portal Link]&feedback=1

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  ⭐ ما هو تقييمكم لخدمتنا؟ رأيكم يهمنا
  عزيزنا [Client Name]،

  أتم فريقنا الفني مؤخراً أعمال صيانة وشفط مصائد الشحوم في [Location]. حرصنا الدائم هو تقديم أعلى معايير الجودة والامتثال الصحي.

  نرجو منكم التكرم بتقييم جودة الخدمة ومشاركة ملاحظاتكم عبر الرابط التالي:
  🔗 [Portal Link]&feedback=1

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 5. Service Completed
- **English**:
  ```text
  ✅ Grease Trap Maintenance Completed Successfully
  Dear [Client Name],

  We are pleased to inform you that the scheduled grease trap cleaning and maintenance for [Location] has been completed successfully today on [Date].

  Your municipal compliance certificate and HD before/after service photos are now available for instant download in your portal:
  🔗 [Portal Link]

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  ✅ تم إنجاز صيانة مصيدة الشحوم بنجاح
  عزيزنا [Client Name]،

  يسرنا إشعاركم بأنه تم إنجاز أعمال شفط وصيانة مصيدة الشحوم لمنشأتكم في [Location] بنجاح اليوم بتاريخ [Date].

  شهادة الامتثال البلدي الرسمية وصور الخدمة قبل وبعد التنظيف متاحة الآن للتحميل الفوري عبر بوابتكم:
  🔗 [Portal Link]

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 6. Service Rescheduled
- **English**:
  ```text
  🗓️ Notice: Grease Trap Service Rescheduled
  Dear [Client Name],

  Please be advised that your scheduled grease trap maintenance for [Location] has been rescheduled to:
  📅 New Service Date: [Scheduled Date]

  If this timing is inconvenient or you require an alternative slot, please let us know.

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  🗓️ إشعار: إعادة جدولة موعد الخدمة
  عزيزنا [Client Name]،

  نود إفادتكم بأنه تم تعديل موعد صيانة مصيدة الشحوم لمنشأتكم في [Location] إلى الموعد الجديد التالي:
  📅 التاريخ الجديد: [Scheduled Date]

  في حال رغبتكم في تعديل الموعد أو تحديد وقت آخر، يرجى إبلاغنا للتنسيق.

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 7. Service Cancelled
- **English**:
  ```text
  ⚠️ Service Cancellation Notice
  Dear [Client Name],

  Please note that the grease trap service scheduled for [Location] on [Date] has been cancelled.

  To book a new maintenance appointment and ensure uninterrupted municipal compliance, please reply to this message or access your client portal:
  🔗 [Portal Link]

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  ⚠️ إشعار: إلغاء موعد الخدمة
  عزيزنا [Client Name]،

  نحيطكم علماً بأنه قد تم إلغاء موعد صيانة مصيدة الشحوم المجدول لمنشأتكم في [Location] بتاريخ [Date].

  لحجز موعد بديل وضمان استمرار الامتثال لمعايير بلدية العين، يرجى الرد على هذه الرسالة أو زيارة بوابتكم:
  🔗 [Portal Link]

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 8. Emergency Service Approved
- **English**:
  ```text
  🚨 Emergency Service Request Approved
  Dear [Client Name],

  Your emergency grease trap service request for [Location] has been approved and dispatched to our rapid response fleet.

  Our technical crew is en route with suction and clearing equipment. You can track your service status directly through your portal:
  🔗 [Portal Link]

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  🚨 تم اعتماد طلب الصيانة الطارئة
  عزيزنا [Client Name]،

  تمت الموافقة على طلب الصيانة الطارئة لمصيدة الشحوم في [Location] وتوجيه فريق الاستجابة السريعة فوراً.

  طاقمنا الفني في طريقه إليكم الآن ومزود بمعدات الشفط والتسليك. يمكنكم متابعة حالة البلاغ عبر بوابتكم:
  🔗 [Portal Link]

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 9. Change on Prices
- **English**:
  ```text
  📢 Notice: Service Tariff / Pricing Adjustment
  Dear [Client Name],

  We appreciate our continued partnership. To maintain our high operational standards, fleet readiness, and certified waste disposal practices, please be informed of an upcoming adjustment to our service pricing effective from [Effective Date].

  You can review your updated contract and pricing schedule directly in your portal:
  🔗 [Portal Link]

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  📢 إشعار: تحديث لائحة الأسعار
  عزيزنا [Client Name]،

  نثمن شراكتكم المستمرة معنا. وحرصاً منا على الحفاظ على أعلى معايير الجودة التشغيلية وجاهزية أسطولنا والالتزام بالتخلص البيئي المعتمد، نود إحاطتكم علماً بتحديث أسعار خدمات الصيانة اعتباراً من [Effective Date].

  يمكنكم مراجعة تفاصيل العقد والأسعار المحدثة عبر بوابتكم الرقمية:
  🔗 [Portal Link]

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 10. Contract Cancellation Notice
- **English**:
  ```text
  📄 Contract Cancellation Notice
  Dear [Client Name],

  This message confirms that your grease trap maintenance service contract for [Location] is scheduled for termination effective [Date].

  All historical service certificates and statements remain archived and accessible in your portal:
  🔗 [Portal Link]

  If you wish to reactivate your coverage or have any questions, our team is ready to assist.

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  📄 إشعار: إنهاء العقد
  عزيزنا [Client Name]،

  تأكيداً على طلبكم أو انتهاء مدة التعاقد، نود إشعاركم بإنهاء عقد صيانة مصيدة الشحوم لمنشأتكم في [Location] اعتباراً من تاريخ [Date].

  تبقى جميع شهادات الصيانة السابقة وسجلات الامتثال محفوظة ومتاحة للتحميل عبر بوابتكم:
  🔗 [Portal Link]

  إذا كنتم ترغبون في إعادة تفعيل الخدمة أو لديكم أي استفسار، فإن فريقنا في خدمتكم دائماً.

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 11. Contract Renewal Notice
- **English**:
  ```text
  📝 Annual Maintenance Contract Renewal Notice
  Dear [Client Name],

  Your annual grease trap maintenance contract for [Location] is approaching its expiration date on [Expiry Date].

  To prevent service interruption and avoid municipal fines, please confirm your contract renewal through your portal or by replying to this message:
  🔗 [Portal Link]

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  📝 إشعار: تجديد العقد السنوي
  عزيزنا [Client Name]،

  نود تذكيركم بأن عقد الصيانة السنوي لمصيدة الشحوم لمنشأتكم في [Location] يقترب من موعد انتهائه بتاريخ [Expiry Date].

  لضمان استمرار الخدمة وتجنب أي مخالفات بلدية، يرجى تأكيد تجديد العقد عبر الرابط أو بالرد على هذه الرسالة:
  🔗 [Portal Link]

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 12. Upcoming Payment
- **English**:
  ```text
  💳 Friendly Reminder: Upcoming Service Payment
  Dear [Client Name],

  This is a friendly reminder that a payment of [Amount] AED for [Location] (Invoice: [Invoice ID]) is scheduled for payment on [Due Date].

  You can view your invoice and payment instructions directly in your portal:
  🔗 [Portal Link]

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  💳 تذكير ودي: دفعة مستحقة قريباً
  عزيزنا [Client Name]،

  نود تذكيركم بموعد استحقاق الدفعة القادمة بمبلغ [Amount] درهم لمنشأتكم في [Location] (فاتورة رقم: [Invoice ID])، والمستحقة بتاريخ [Due Date].

  يمكنكم الاطلاع على الفاتورة وتفاصيل السداد عبر بوابتكم:
  🔗 [Portal Link]

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 13. Outstanding Bill
- **English**:
  ```text
  📋 Statement Notice: Outstanding Invoice Balance
  Dear [Client Name],

  Our accounting records indicate an outstanding balance of [Amount] AED for grease trap services provided at [Location] (Invoice: [Invoice ID]).

  Please arrange settlement at your earliest convenience to keep your account in good standing. View your official statement:
  🔗 [Portal Link]

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  📋 إشعار كشف حساب: فاتورة معلقة
  عزيزنا [Client Name]،

  تفيد سجلاتنا المحاسبية بوجود رصيد مستحق بقيمة [Amount] درهم عن خدمات صيانة مصائد الشحوم في [Location] (فاتورة رقم: [Invoice ID]).

  يرجى التكرم بالترتيب لسداد المبلغ في أقرب وقت لتسوية الحساب. يمكنكم معاينة كشف الحساب الرسمي:
  🔗 [Portal Link]

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 14. Overdue Bill Alert
- **English**:
  ```text
  ⚠️ Urgent Alert: Overdue Account Balance
  Dear [Client Name],

  Your account currently has an overdue balance of [Amount] AED for [Location] which was due on [Due Date].

  To prevent suspension of maintenance visits and potential municipal compliance issues, please settle this overdue amount immediately. View bill:
  🔗 [Portal Link]

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  ⚠️ تنبيه عاجل: فاتورة متأخرة السداد
  عزيزنا [Client Name]،

  نلفت عنايتكم الكريمة إلى وجود رصيد متأخر السداد بقيمة [Amount] درهم لمنشأتكم في [Location] كان مستحقاً بتاريخ [Due Date].

  لتفادي تعليق زيارات الصيانة الدورية وتجنب أي مخالفات رقابية، يرجى سداد المبلغ المتأخر على وجه السرعة عبر الرابط:
  🔗 [Portal Link]

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 15. Upcoming Visit
- **English**:
  ```text
  🚛 Scheduled Grease Trap Service Visit Reminder
  Dear [Client Name],

  Our technical service crew is scheduled to visit your facility at [Location] on [Scheduled Date] for routine grease trap cleaning and inspection.

  Please ensure our team has safe and unobstructed access to the grease trap unit. Track your visit details:
  🔗 [Portal Link]

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  🚛 تذكير: موعد زيارة صيانة مصيدة الشحوم
  عزيزنا [Client Name]،

  من المقرر قيام فريقنا الفني بزيارة منشأتكم في [Location] بتاريخ [Scheduled Date] لإجراء أعمال الشفط والصيانة الدورية للمصيدة.

  يرجى التكرم بضمان تسهيل وصول الفريق إلى موقع مصيدة الشحوم. لمتابعة تفاصيل الزيارة:
  🔗 [Portal Link]

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

### 16. Custom Manual Message
- **English**:
  ```text
  [Custom Message Text]

  Thank you for choosing Wingi.

  Wingi Team.
  ```
- **Arabic**:
  ```text
  [نص الرسالة المخصصة]

  شكراً لاختياركم وينجي.

  فريق وينجي.
  ```

---

## 3. Detailed Architecture for Billing Period Dispatch in Accounting Desk

In `src/components/CollectingTeamExporter.tsx`:
1. **Modal Enhancements**:
   - Inside `showDispatchModal`:
     - **Period Filter Mode**:
       1. `All Periods`: Dispatches all selected/pending records.
       2. `Period Range`: Select `Start Period` (e.g., Period 1) to `End Period` (e.g., Period 5) or numeric range.
       3. `Specific Periods Checkboxes`: Renders pills or clean checkboxes for every distinct period present in `availablePeriods` (e.g., *April 2026*, *May 2026*, etc.) with quick "Select All" / "Clear".
     - **Live Filtered Count**:
       $$\text{Eligible Records} = \text{selectedRecordsList.filter}(r \implies \text{matchesPeriodSelection}(r))$$
       Displays: *"Will dispatch 14 bills (3,850.00 AED) matching selected period(s) to [Collector Name]"*.
2. **Execution (`handleConfirmDispatch`)**:
   - Loops through only the bills matching the period criteria, updating Firestore documents with:
     ```ts
     {
       dispatchedToCollector: collectorName,
       dispatchedAt: new Date().toISOString(),
       notes: `${r.notes}\n[Dispatched to ${collectorName} on ${handoverDate} (Period: ${r.billingPeriod})]`
     }
     ```
   - Triggers `onRefreshRecords` and clear feedback toast.

---

## 4. Verification & Testing Steps
1. Run `lint_applet` (`tsc --noEmit`) to ensure clean typing across all 16 template identifiers and dispatch functions.
2. Run `compile_applet` to confirm zero build errors.
3. Test WhatsApp Center template switching, language toggle (AR/EN), dynamic variable injection, and WhatsApp URL generation.
4. Test Accounting Desk Collector Dispatch modal with "All", "Period 1-5 Range", and specific period checkboxes.

# Interactive Bilingual Spotlight Walkthrough (English & Arabic)

A skippable, one-time interactive spotlight tour that highlights specific buttons across the application one by one with a darkened backdrop cut-out and an attached bilingual callout textbox explaining exactly what each button does in both English and Arabic stacked simultaneously, with the **Skip button styled as the most visually prominent button in color**.

---

### User Review & Critical Decisions

> [!IMPORTANT]
> Key revisions incorporating your feedback:
> - **High-Visibility "Skip" Button**: The **Skip Tour (تخطي الجولة)** button is styled as the **most prominent and vibrant button in color** on the card (using a vivid golden amber / sunset gradient with bold font, distinct border, and soft glowing shadow), ensuring anyone who wants to skip can spot it instantly.
> - **Darkened Backdrop with Cut-out Spotlight**: An SVG overlay darkens the background while casting an illuminated spotlight with a glowing pulse ring around the target button.
> - **Attached Floating Callout Box**: Dynamically tracks element position with an arrow pointing right at the target button.
> - **Stacked Bilingual Text**: Every card presents English on top and Arabic directly below with full RTL typography.
> - **Device Memory**: Once skipped or finished, the tutorial is permanently remembered on that device so it never pops up again automatically, but can be relaunched anytime from Settings / Profile.

- **Confirmed Decision 1**: Skip button is the most eye-catching, highest-contrast colored button on every card (vibrant amber-orange gradient `bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-bold shadow-lg shadow-amber-500/30`).
- **Confirmed Decision 2**: Interactive spotlight cut-out overlay with attached floating arrow callout card next to each target button.
- **Confirmed Decision 3**: Stacked bilingual text format displaying both English and Arabic simultaneously inside each callout box.
- **Confirmed Decision 4**: Device-remembered suppression upon finish or skip (`wingi_spotlight_tour_done_${role}` in `localStorage`), with replay buttons in Profile/Settings menus and navigation headers.

---

### 1. Overview & Core Concept

- **What It Does**:
  Instead of an abstract center popup, the app runs an interactive guided walkthrough. When a user arrives (as Guest, Client, or Employee), the interface darkens, spotlights the exact button in the UI, and attaches a floating callout card explaining what the button does in both English and Arabic.
- **Target Audience / Roles**:
  - **Guests (Home Page)**: Highlights "Request Quote", "Packages & Services", "24/7 Emergency Hotline", "Client Portal Login", "Employee Portal Login", and "Language Switcher".
  - **Clients (Client Portal)**: Highlights "Request a Service", "Active Contracts & QR Certificates", "Notification Bell", "Branch Profile & Account Settings", and "Emergency Support".
  - **Employees (Staff Dashboard & Operations)**: Highlights "Navigation Tabs (Dashboard, Calendar, Operations, Chat)", "Broadcast Announcements", "Real-Time Fleet & Dispatch", and "Profile & Quick Tour Replay".
- **Key Value**:
  Users get immediate spatial understanding of where things are in the interface and what each action triggers, with clear bilingual text and an unmistakably visible Skip button so users always feel in full control.

---

### 2. User Experience & Visual Design

#### Visual Layout & High-Visibility Skip Button
- **Skip Button Prominence**:
  - **Color & Weight**: Vibrant amber/gold-orange gradient (`bg-gradient-to-r from-amber-500 via-amber-400 to-orange-500 text-slate-950 font-extrabold shadow-md shadow-amber-500/25 ring-1 ring-amber-300`).
  - **Copy**: Bilingual stacked or side-by-side: `Skip Tour · تخطي الجولة ✕`
  - **Visual Hierarchy**: Next/Back buttons adopt a calm, modern indigo-slate tone so the Skip action remains the unmistakable primary visual anchor for anyone seeking a swift exit.
- **Darkened Backdrop**: High-contrast backdrop (`rgba(10, 15, 29, 0.78)`) rendered via an SVG mask or coordinate cut-out with smooth glowing ring around the highlighted target button (`border: 2px solid #00f0ff; box-shadow: 0 0 25px rgba(0, 240, 255, 0.45)`).
- **Floating Callout Textbox**:
  - Measures `targetRect = element.getBoundingClientRect()`.
  - Calculates optimal position (bottom, top, right, or left) dynamically with viewport boundary clamping (prevents offscreen rendering on mobile and desktop).
  - An SVG arrow points directly to the center of the highlighted button.
  - Smooth animated transitions as the spotlight moves between buttons.

#### Stacked Bilingual Card Architecture
Each callout box displays:
1. **Header Row**:
   - Step indicator: `Step X of Y · خطوة X من Y`
   - High-contrast **Skip Button** prominently anchored in the header or primary action slot.
2. **English Content Section**:
   - Bold English Title (e.g., `⚡ Request a Quote & Instant Plan Recommendation`)
   - English description explaining what clicking this button does.
3. **Subtle Divider**: Clean hairline separator (`border-slate-700/60`).
4. **Arabic Content Section (RTL)**:
   - Arabic Title in Cairo/IBM Plex Sans Arabic (e.g., `⚡ طلب تسعيرة والتوصية بالباقة الذكية`)
   - Arabic description explaining the exact feature in clear business Arabic.
5. **Footer Action Controls**:
   - **Vibrant Primary Skip Button**: `Skip Tour · تخطي الجولة` (Golden Amber gradient)
   - Secondary Nav Buttons: `Back / السابق` (Slate outline) and `Next / التالي` or `Finish / تم وإنهاء` (Cyan/Indigo).

---

### 3. Key Product Decisions & Trade-Offs

- **Decision 1: Skip Button Visual Prominence**
  - *Chosen Approach*: Golden amber high-contrast palette with solid dark typography and soft outer glow, making it immediately visible above all other UI elements.
  - *Why*: Satisfies user requirement directly and prevents user friction if they want to get straight to work.
- **Decision 2: Element Targeting Strategy (`data-tour` attributes)**
  - *Chosen Approach*: Assign distinct `data-tour="..."` attributes to target buttons (e.g., `data-tour="request-service"`, `data-tour="emergency-hotline"`).
  - *Why*: Immune to DOM refactors and class name changes.
- **Decision 3: Device Memory & Suppression**
  - *Chosen Approach*: Store completion state in `localStorage` keyed by role: `wingi_spotlight_tour_guest`, `wingi_spotlight_tour_client`, `wingi_spotlight_tour_employee`.
  - *Why*: Once skipped or completed, the tour is suppressed permanently on that device unless triggered via Settings/Profile.

---

### 4. Technical Architecture & Data Strategy

```
┌────────────────────────────────────────────────────────────────────────┐
│                        SpotlightTourManager                            │
│  - Active role detection: 'guest' | 'client' | 'employee'              │
│  - LocalStorage device suppression check                               │
│  - Step state: currentStepIndex, isVisible, targetRect                 │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
          ┌─────────────────────────┴─────────────────────────┐
          ▼                                                   ▼
┌──────────────────────────────┐            ┌──────────────────────────────────┐
│     SpotlightBackdrop        │            │       SpotlightCalloutCard       │
│ - Full-screen SVG overlay    │            │ - Dynamic viewport positioning   │
│ - Cutout rect around target  │            │ - Pointer arrow directed at box  │
│ - Neon pulse border glow     │            │ - Stacked English & Arabic copy  │
│ - Smooth position transition │            │ - ★ High-visibility Amber Skip ★ │
└──────────────────────────────┘            └──────────────────────────────────┘
                                                              │
                                            ┌─────────────────┴────────────────┐
                                            ▼                                  ▼
                                    [Skip / Finish]                    [Replay Tour]
                                 Sets localStorage key             Profile & Settings UI
                                 Closes walkthrough                Triggers openTour(role)
```

#### Step Sequences:
1. **Guest Tour (Home Page)**:
   - `[data-tour="guest-emergency"]`: 24/7 Hotline & Emergency Dispatch · الخط الساخن للطوارئ
   - `[data-tour="guest-calculator"]`: Smart Plan Recommendation & Quote Request · حاسبة الباقات وطلب عرض السعر
   - `[data-tour="guest-packages"]`: Commercial Packages & Services Explorer · استعراض باقات الصيانة
   - `[data-tour="guest-client-portal"]`: Client Portal Access · تسجيل الدخول لبوابة العملاء
   - `[data-tour="guest-employee-portal"]`: Employee & Staff Access · بوابة الموظفين وفريق العمل
   - `[data-tour="guest-language-toggle"]`: Bilingual English/Arabic Switch · زر التبديل بين اللغتين

2. **Client Tour (Client Portal)**:
   - `[data-tour="client-request-service"]`: Request a Service Button · زر طلب خدمة جديدة فورية
   - `[data-tour="client-tab-overview"]`: Live Dashboard & Service Tracking · لوحة المتابعة وتتبع حالة الطلبات
   - `[data-tour="client-tab-certificates"]`: Municipality QR Certificates · شهادات البلدية المعتمدة
   - `[data-tour="client-notifications"]`: Real-Time Dispatch & Broadcast Bell · جرس الإشعارات المباشرة
   - `[data-tour="client-tab-account"]`: Branch Profile, Settings & Replay Tour · ملف الفرع والإعدادات وإعادة الجولة

3. **Employee Tour (Staff Portal)**:
   - `[data-tour="emp-tabs-nav"]`: Operational Workspaces & Daily Schedules · مساحات العمل التشغيلية والجداول
   - `[data-tour="emp-broadcast-btn"]`: Manager Broadcast & Emergency Alerts · البث الإداري وتنبيهات الطوارئ
   - `[data-tour="emp-chat-nav"]`: Team Channels & Field Group Chats · غرف الدردشة الميدانية والتواصل الفوري
   - `[data-tour="emp-notifications"]`: Job Dispatch & Schedule Notifications · إشعارات التكليف بمهام العمل
   - `[data-tour="emp-profile-menu"]`: Staff Profile, Preferences & Quick Tour · الملف الشخصي وإعادة تشغيل الجولة

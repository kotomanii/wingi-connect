# Real-Time Messaging, Announcements & Closed-App Device Push Architecture

Restructure the messaging and broadcast infrastructure into a modern WhatsApp/Slack-style two-pane chat system for direct and group communications, paired with a dedicated company-wide Announcements feed for broadcasts. Establish guaranteed end-to-end delivery with real-time Firestore synchronization, live in-app Notification Hub alerts, unread counters, and background Web Push notifications that wake up devices and display native system alerts even when the application is completely closed.

## User Review & Critical Decisions

> [!IMPORTANT]
> The following product and design decisions have been aligned based on user clarification and will govern the implementation:

- **Confirmed Decision 1 (Closed-App Device Notifications)**: When a message or broadcast announcement is sent, the recipient device must receive a native device notification on the lock screen / notification center even if the web app or browser tab is completely closed. This is powered by native Web Push (`web-push` on server, `sw.js` on device) with high-urgency wake packets, sound, and vibration.
- **Confirmed Decision 2 (Chat Interface)**: Modern two-pane layout featuring a responsive conversations list (Direct chats with employees & clients, team channels, and client channels) alongside an active, rich conversation workspace with message threading, read receipts, media uploads, and audio chimes.
- **Confirmed Decision 3 (Broadcasts / Announcements)**: Restructured from a basic transient modal into a dedicated Announcements feed with priority categorization (`urgent`, `critical`, `general`, `maintenance`), unread indicators, persistent historical view, and rich multimedia cards.
- **Confirmed Decision 4 (Client Portal Integration)**: Clients will have dual access to communicate with operations staff: both a dedicated "Messages & Announcements" navigation tab in the portal menu and a persistent floating chat bubble available on all pages.
- **Confirmed Decision 5 (Dual-Sided Subscription Registration)**: Both staff members (technicians, dispatchers, managers) and clients will automatically register and maintain active device push subscriptions in Firestore `push_subscriptions` tagged with their respective user/client IDs so closed-app alerts reach the exact right devices.

---

## 1. Overview & Core Concept

### What It Does
- **Full-Featured Chat Experience**: Users (admins, technicians, dispatchers, and clients) can engage in direct 1-to-1 chats, role-based channels, and dedicated client-support conversations with real-time text, images, read status, and message timestamps.
- **Centralized Announcements Stream**: Broadcasts are transformed into official company announcements. Administrators and managers can publish announcements targeted to all employees, all clients, or specific recipients. Recipients see an unread badge, detailed priority tags, and formatted attachments.
- **Closed-App Native Device Push Alerts**:
  - Operates via the background Service Worker (`public/sw.js`) independently of whether the browser or PWA is open or closed.
  - When a message or broadcast is dispatched, the server's Web Push service sends an encrypted payload to the browser vendor's Push Service (Google FCM / Apple APNs / Mozilla Push).
  - The device OS receives the packet, wakes up the service worker in the background, and triggers `self.registration.showNotification(...)`.
  - Appears on the device lock screen, notification shade, and desktop alert center with app icon, sound, vibration pattern, message preview, and actionable "Open" / "Dismiss" buttons.
  - Tapping the notification automatically launches or focuses the app directly onto the corresponding conversation or announcement.
- **In-App Notification Hub Sync**: Both staff (`ServiceNotificationBell`) and clients (`ClientNotificationBell`) feature an unread badge count, preview list, and instant navigation to the unread message thread or announcement.

### Target Audience & Personas
- **Field Employees & Technicians**: Receive urgent dispatch instructions or client questions directly on their phone lock screen even while driving or with their phone in their pocket.
- **Commercial Clients (Restaurants & Facilities)**: Instantly receive service completion certificates, urgent operational announcements, and direct technician messages without needing to keep the portal open.
- **IT & Operations Management**: Broadcast emergency notices across all client and staff devices simultaneously, ensuring 100% receipt visibility.

---

## 2. User Experience & Visual Design

### Key User Flows

#### A. Closed-App Notification Flow (Device Lock Screen)
1. **Device Enrollment**: Upon logging into the Employee Dashboard or Client Portal, the app requests notification permission (if not already granted) and registers a Web Push subscription tied to the user's ID/client ID into `push_subscriptions`.
2. **App Closed State**: The user closes their browser, locks their smartphone or tablet, or puts their laptop to sleep.
3. **Trigger Event**: A staff member sends a message or publishes an announcement.
4. **Device Alert**:
   - Device wakes with an audible chime and vibration.
   - Lock screen banner displays: `💬 New Message from [Sender Name]` or `📢 Urgent Announcement: [Title]`, along with a snippet of the text.
5. **Direct Deep Link**: Tapping the notification unlocks into the app and navigates immediately to the active conversation or announcement post.

#### B. Staff / Employee Flow
1. **Accessing Messages**: Staff click the "Messages" tab in the main sidebar or floating chat badge.
2. **Conversation List (Left Pane)**:
   - Filter chips: `All`, `Clients`, `Team Members`, `Announcements`.
   - Search bar: Instantly finds conversations by client name, employee name, or keyword.
   - Conversation row: Displays avatar, online/offline status dot, contact name, role or business name, last message snippet, timestamp, and red unread counter badge.
3. **Active Chat (Right Pane)**:
   - Header: Contact info, phone number, branch/role, and quick contact action buttons.
   - Message Stream: WhatsApp-style speech bubbles with distinct sender (indigo/blue) vs. recipient (slate/white in dark mode) styling, delivery checkmarks, and timestamps.
   - Input Bar: Text box with auto-expanding textarea, emoji/quick-replies, image attachment picker, and high-contrast send button.
4. **Publishing Announcements**: Staff with permissions click "New Announcement" at the top of the Announcements tab, select target audience (All Staff, All Clients, Specific), select priority level, attach media, and broadcast.

#### C. Client Portal Flow
1. **Navigation Entry**: Client navigates via the new "Messages & Announcements" navigation tab or taps the floating messenger bubble at the bottom right.
2. **Client Chat View**: Shows their dedicated direct conversation with Wingi Operations / Assigned Technician, plus a tab for official Company Announcements.
3. **Real-Time Interaction**: Incoming staff replies show instant typing/message animations, update the unread badge on their top notification bell, and sound a polite chime.

### Visual Identity & Theme
- **Theme Consistency**: Seamlessly integrates with Wingi's dark/light modern slate aesthetic (`bg-slate-900` / `bg-slate-950` in dark mode, crisp `bg-white` / `bg-slate-50` in light mode).
- **Zero-Pill Discipline**: Metadata (timestamps, sender roles, message read statuses) rendered as clean unboxed inline text with typographic bullet separators (`·`).
- **Interactive Controls**: Segmented controls for switching conversation filters; high-contrast action buttons (`bg-indigo-600 hover:bg-indigo-500` or `bg-amber-600` for urgent announcements).
- **Responsive Dual-Pane**: On desktop/tablet, both conversation list and active chat display side-by-side. On mobile screens ($<768\text{px}$), transitions seamlessly between conversation list view and active chat with a smooth "Back" navigation chevron.

---

## 3. Key Product Decisions & Trade-Offs

### Decision 1: Closed-App Native Web Push via Service Worker
- **Chosen Approach**: Utilize the standard W3C Push API + Service Worker (`public/sw.js`) backed by the Node/Express server `web-push` module with high-urgency VAPID payload delivery.
- **Why**: This is the only web standard capable of waking a mobile phone (Android Chrome, iOS Safari PWA) or desktop OS when the browser tab or PWA is completely closed.
- **Alternatives Considered**: Polling via `setInterval`. Rejected because browser tabs stop timers when backgrounded or closed, failing completely when the app is shut.

### Decision 2: Automatic Push Subscription Registration & Health Check
- **Chosen Approach**: Automatically register and sync device push subscription credentials on user login / client portal load, saving `{ endpoint, keys, userId, clientId, role, updatedAt }` in Firestore `push_subscriptions`. Auto-clean expired or invalid endpoints.
- **Why**: Ensures every user device is registered without requiring complicated manual steps, while keeping the subscription directory fresh.

### Decision 3: Unified Data Schema for Staff and Client Messages
- **Chosen Approach**: Store all real-time chat interactions inside the centralized Firestore `chat_messages` collection, indexing with `channelId`, `senderId`, `recipientId`, and `audienceRole`.
- **Why**: Eliminates siloed messaging systems. Any message sent to a client (`recipientId: client.id`) or received from a client flows through the exact same real-time listener, enabling staff and clients to talk on the same unified thread.

### Decision 4: Announcements as a Dedicated First-Class View
- **Chosen Approach**: Elevate broadcasts into a full "Announcements" desk accessible directly within the chat system and portal navigation, rather than relying on an ephemeral popup modal that can be missed or dismissed.
- **Why**: Matches user expectations from apps like Slack, Microsoft Teams, and WhatsApp Channels, giving official notices a permanent, searchable home.

---

## 4. Technical Architecture & Data Strategy

### System Architecture Diagram

```
┌────────────────────────────────────────────────────────────────────────┐
│                          User Client Interfaces                        │
├───────────────────────────────────┬────────────────────────────────────┤
│      Employee Dashboard App       │       Client Portal Interface      │
│   ┌───────────────────────────┐   │   ┌────────────────────────────┐   │
│   │   EmployeeChat Component  │   │   │   ClientPortal Messages    │   │
│   │  (Two-Pane Messenger &    │   │   │  (Dedicated Tab + Floating)│   │
│   │    Announcements Feed)    │   │   └─────────────┬──────────────┘   │
│   └─────────────┬─────────────┘   │                 │                  │
│                 │                 │                 │                  │
│   ┌─────────────┴─────────────┐   │   ┌─────────────┴──────────────┐   │
│   │  ServiceNotificationBell  │   │   │   ClientNotificationBell   │   │
│   │     (Notification Hub)    │   │   │     (Notification Hub)     │   │
│   └─────────────┬─────────────┘   │   └─────────────┬──────────────┘   │
└─────────────────┼─────────────────┴─────────────────┼──────────────────┘
                  │                                   │
                  ▼                                   ▼
┌────────────────────────────────────────────────────────────────────────┐
│                      Firestore Real-Time Database                      │
├────────────────────────────────────────────────────────────────────────┤
│  • chat_messages: { channelId, senderId, recipientId, content, media } │
│  • broadcasts:    { title, message, priority, audienceType, targetIds }│
│  • push_subscriptions: { endpoint, keys, userId, role, clientId }     │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│                   Express Backend & Web Push Service                   │
├────────────────────────────────────────────────────────────────────────┤
│  POST /api/send-push                                                   │
│   ├── Queries push_subscriptions for target (recipientId / clientId)   │
│   ├── Signs VAPID payload with urgency="high", TTL=86400               │
│   └── Dispatches notification to Google FCM / Apple APNs / Mozilla     │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────┐
│                Device Operating System & Service Worker                │
│                 (WHEN APP IS CLOSED OR SCREEN IS LOCKED)               │
├────────────────────────────────────────────────────────────────────────┤
│  public/sw.js                                                          │
│   ├── Push service wakes device in background                          │
│   ├── Fires 'push' event in Service Worker                             │
│   ├── self.registration.showNotification(title, { body, badge, icon,   │
│   │     vibrate: [300, 100, 300], requireInteraction: true })          │
│   └── 'notificationclick' opens app and navigates to the chat/post     │
└────────────────────────────────────────────────────────────────────────┘
```

### Component & File Work Breakdown

1. **`server.ts`**:
   - Enhance `/api/send-push` to reliably target:
     - `recipientUserId` (matches `userId` or `email` in `push_subscriptions`)
     - `recipientClientId` (matches `clientId` in `push_subscriptions`)
     - `channelId` / `role` / `audience` (`all_employees`, `all_clients`, `all`)
   - Handle payload formatting with sound, vibration, high-urgency, and deep link URL (`/?tab=messages&dm=...`).

2. **`public/sw.js`**:
   - Ensure push event handler unpacks title, body, icon, vibration, tag, and custom data payload cleanly.
   - Ensure `notificationclick` handler focuses existing window or opens new window pointing to the targeted chat conversation or announcement URL.

3. **`src/utils/pushNotifications.ts`**:
   - Add robust device registration method that stores subscription with `{ endpoint, keys, userId, role, clientId, device: navigator.userAgent }`.
   - Add trigger helper `dispatchPushForMessage(msg)` and `dispatchPushForBroadcast(broadcast)`.

4. **`src/components/EmployeeChat.tsx`**:
   - Overhaul into clean two-pane layout (conversations left pane, active chat right pane, with mobile back drawer).
   - Add top tabs: **💬 Chats** and **📢 Announcements**.
   - Direct chats with employees and clients listed with unread count badges.
   - When sending a message or broadcast, write to Firestore and invoke `dispatchPushForMessage` to wake offline recipients.

5. **`src/components/ClientPortal.tsx`**:
   - Add main navigation tab: `messages` ("الرسائل والتعاميم" / "Messages & Announcements").
   - Embed real-time chat interface connecting client directly to Wingi operations team.
   - Embed dedicated Announcements feed showing client-relevant notices.
   - Add persistent floating chat bubble in bottom-right corner with live unread badge.
   - Auto-register client's device for Web Push notifications on portal mount.

6. **`src/components/ClientNotificationBell.tsx` & `src/components/ServiceNotificationBell.tsx`**:
   - Listen to real-time `chat_messages` collection filtered for current user.
   - Update unread count badges instantly and show message previews.
   - Clicking notification jumps straight to the conversation in the chat interface.

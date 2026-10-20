import React from 'react';

interface DeviceNotificationBannerProps {
  language: 'en' | 'ar';
  userRole?: string;
  userName?: string;
  userId?: string;
  clientId?: string;
  clientName?: string;
}

export default function DeviceNotificationBanner(_props: DeviceNotificationBannerProps) {
  // Device notification banners at the top of the app are permanently removed per user specification
  return null;
}

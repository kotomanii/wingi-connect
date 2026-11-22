import { useState, useEffect } from 'react';
import {
  isAppOnlineNow,
  probeConnectivity,
  subscribeConnectivity,
} from './networkConnectivity';

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState<boolean>(() => isAppOnlineNow());

  useEffect(() => {
    setIsOnline(isAppOnlineNow());
    const unsub = subscribeConnectivity((online) => {
      setIsOnline(online);
    });
    void probeConnectivity(false);
    return unsub;
  }, []);

  return isOnline;
}

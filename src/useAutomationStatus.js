import { useEffect, useState } from "react";

export function useAutomationStatus(interval=60_000) {
  const [status, setStatus] = useState(null);
  const [refreshCount, setRefreshCount] = useState(0);
  useEffect(() => {
    let request;
    async function refresh() {
      if (!window.SellerFlowRuntime?.enabled || document.visibilityState==="hidden") return;
      request?.abort();
      const current = new AbortController();
      request = current;
      try {
        const response = await fetch("/api/automation?action=status", { signal: current.signal });
        const data = await response.json();
        if (!current.signal.aborted) setStatus(previous => response.ok && data.ok ? data : { ...previous, unavailable: true });
      } catch {
        if (!current.signal.aborted) setStatus(previous => ({ ...previous, unavailable: true }));
      }
    }
    refresh();
    window.addEventListener("sellerflow-runtime-status", refresh);
    const timer = setInterval(refresh, interval);
    document.addEventListener("visibilitychange",refresh);
    return () => {
      request?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange",refresh);
      window.removeEventListener("sellerflow-runtime-status", refresh);
    };
  }, [refreshCount, interval]);

  return { status, refresh: () => setRefreshCount(count => count + 1) };
}

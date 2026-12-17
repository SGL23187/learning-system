import { useRef, type TouchEvent } from 'react';

const LAB_DOWNLOAD_PATH = /^\/api\/lab-exports\/[a-f0-9]{64}$/;

/** Top-level navigation to the short-lived attachment URL: works with trusted touch/click and async receipts without relying on programmatic a.click/download. */
export const labDownloadNavigator = { launch(downloadUrl: string): boolean { if (!LAB_DOWNLOAD_PATH.test(downloadUrl)) return false; window.location.assign(downloadUrl); return true; } };
export function launchLabDownload(downloadUrl: string): boolean { return labDownloadNavigator.launch(downloadUrl); }

/** Handle real tap and click in the same user gesture. touchend fires even when a mobile browser does not synthesize a click for a button; preventDefault avoids a duplicate click, and the timestamp guard protects against double delivery. */
export function useLabDownloadGesture(dedupeMs = 1200): { onClick: (downloadUrl: string) => void; onTouchEnd: (event: TouchEvent<HTMLElement>, downloadUrl: string) => void } {
  const lastLaunch = useRef(0);
  const launch = (downloadUrl: string) => { const now = Date.now(); if (now - lastLaunch.current < dedupeMs) return; if (launchLabDownload(downloadUrl)) lastLaunch.current = now; };
  return { onClick: launch, onTouchEnd: (event, downloadUrl) => { event.preventDefault(); launch(downloadUrl); } };
}

import { useEffect } from 'react'

export type Notification = { message: string; tone: 'success' | 'warning' | 'danger' }

export default function NotificationToast({ notification, onDismiss }: { notification: Notification | null; onDismiss: () => void }) {
  useEffect(() => {
    if (!notification) return
    const timer = window.setTimeout(onDismiss, 8000)
    return () => window.clearTimeout(timer)
  }, [notification, onDismiss])

  if (!notification) return null
  return <div className={`toast toast-${notification.tone}`} role="status" aria-live="polite">
    <span>{notification.message}</span>
    <button onClick={onDismiss} aria-label="Tutup notifikasi">×</button>
  </div>
}

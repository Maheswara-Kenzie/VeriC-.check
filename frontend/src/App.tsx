import { useState } from 'react'
import InspectorPanel from './features/inspections/components/InspectorPanel'
import SupervisorPanel from './features/supervisor/components/SupervisorPanel'
import AnalyticsPanel from './features/analytics/components/AnalyticsPanel'
import ReportsPanel from './features/reports/components/ReportsPanel'

type View = 'staff' | 'supervisor' | 'analytics' | 'reports'

const navigation: { id: View; label: string; icon: string }[] = [
  { id: 'staff', label: 'Staf QC', icon: 'fact_check' },
  { id: 'supervisor', label: 'Supervisor', icon: 'verified_user' },
  { id: 'analytics', label: 'Analitik', icon: 'bar_chart' },
  { id: 'reports', label: 'Riwayat & Laporan', icon: 'history' },
]

const headings: Record<View, { eyebrow: string; title: string; description: string }> = {
  staff: { eyebrow: 'INSPEKSI TERSTRUKTUR', title: 'Inspeksi Produk', description: 'Ikuti setiap langkah SOP secara berurutan. Hasil ukur dan catatan tersimpan sebagai jejak audit.' },
  supervisor: { eyebrow: 'TINJAUAN KEPUTUSAN', title: 'Antrean Supervisor', description: 'Tinjau hasil pemeriksaan yang tertahan, lalu berikan keputusan dengan catatan audit.' },
  analytics: { eyebrow: 'KONTROL KUALITAS', title: 'Analisis QC', description: 'Pantau hasil inspeksi, titik eskalasi, dan progres batch dari data tersimpan.' },
  reports: { eyebrow: 'JEJAK AUDIT', title: 'Riwayat & Laporan', description: 'Cari hasil inspeksi, status WMS, dan keputusan Supervisor per unit.' },
}

export default function App() {
  const [view, setView] = useState<View>('staff')
  const heading = headings[view]
  return <div className="app-shell">
    <header className="app-header">
      <div className="header-inner">
        <button className="brand-lockup" onClick={() => setView('staff')} aria-label="Buka ruang Staf QC"><span className="brand-mark">V</span><span><strong>VeriC-.check</strong><small>QC WORKSPACE</small></span></button>
        <nav className="desktop-nav" aria-label="Ruang kerja">
          {navigation.map(item => <button key={item.id} aria-current={view === item.id ? 'page' : undefined} className={`nav-tab ${view === item.id ? 'nav-tab-active' : ''}`} onClick={() => setView(item.id)}>{item.label}</button>)}
        </nav>
      </div>
    </header>
    <main className="app-main" id="main-content">
      <div className="page-heading"><p className="eyebrow">{heading.eyebrow}</p><h1>{heading.title}</h1><p>{heading.description}</p></div>
      {view === 'staff' && <InspectorPanel onOpenReports={() => setView('reports')} />}
      {view === 'supervisor' && <SupervisorPanel />}
      {view === 'analytics' && <AnalyticsPanel />}
      {view === 'reports' && <ReportsPanel />}
      <footer className="app-footer"><span>VeriC-.check · prototipe QC</span><span>Inspeksi berbasis teks, boolean, dan angka</span></footer>
    </main>
    <nav className="mobile-nav" aria-label="Navigasi utama">
      {navigation.map(item => <button key={item.id} aria-current={view === item.id ? 'page' : undefined} className={`mobile-nav-item ${view === item.id ? 'mobile-nav-active' : ''}`} onClick={() => setView(item.id)}>
        <span className="material-symbols-outlined" aria-hidden="true">{item.icon}</span><span>{item.label}</span>
      </button>)}
    </nav>
  </div>
}

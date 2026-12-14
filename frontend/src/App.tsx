import { useState } from 'react'
import InspectorPanel from './features/inspections/components/InspectorPanel'
import SupervisorPanel from './features/supervisor/components/SupervisorPanel'

type View = 'staff' | 'supervisor'

export default function App() {
  const [view, setView] = useState<View>('staff')
  return <main className="min-h-screen bg-white text-neutral-800">
    <header className="border-b border-neutral-200 bg-white/95">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-5 lg:px-8">
        <a href="#home" className="flex items-center gap-3" aria-label="VeriC-.check beranda"><span className="brand-mark">V</span><span><strong className="block text-base tracking-tight">VeriC-.check</strong><small className="text-neutral-500">QC WORKSPACE</small></span></a>
        <nav className="flex rounded-xl border border-neutral-200 bg-neutral-100 p-1" aria-label="Pilih ruang kerja">
          <button onClick={() => setView('staff')} aria-pressed={view === 'staff'} className={`nav-tab ${view === 'staff' ? 'nav-tab-active' : ''}`}>Staf QC</button>
          <button onClick={() => setView('supervisor')} aria-pressed={view === 'supervisor'} className={`nav-tab ${view === 'supervisor' ? 'nav-tab-active' : ''}`}>Supervisor</button>
        </nav>
      </div>
    </header>
    <section className="mx-auto max-w-7xl px-5 py-8 lg:px-8 lg:py-12">
      <div className="mb-8 max-w-2xl"><p className="eyebrow">{view === 'staff' ? 'INSPEKSI TERSTRUKTUR' : 'TINJAUAN KEPUTUSAN'}</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-900 sm:text-4xl">{view === 'staff' ? 'Pastikan setiap unit mengikuti SOP.' : 'Keputusan QC dengan konteks lengkap.'}</h1>
      <p className="mt-3 leading-7 text-neutral-600">{view === 'staff' ? 'Kirim hasil ukur dan kondisi tekstual sesuai urutan. Label terbuka setelah semua langkah lolos.' : 'Periksa reasoning, hasil ukur, dan catatan sebelum graph dilanjutkan.'}</p></div>
      {view === 'staff' ? <InspectorPanel /> : <SupervisorPanel />}
      <footer className="mt-10 flex flex-wrap justify-between gap-2 border-t border-neutral-200 pt-5 text-xs text-neutral-500"><span>VeriC-.check · prototipe QC</span><span>Inspeksi berbasis teks, boolean, dan angka</span></footer>
    </section>
  </main>
}

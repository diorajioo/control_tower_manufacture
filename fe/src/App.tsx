import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import DashboardPage from './pages/Dashboard'
import LeadTimePage from './pages/LeadTime'
import OutputPage from './pages/Output'
import MonitorPage from './pages/Monitor'
import SettingsPage from './pages/Settings'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/lead-time" element={<LeadTimePage />} />
        <Route path="/output" element={<OutputPage />} />
        <Route path="/monitor" element={<MonitorPage />} />
        <Route path="/dashboard/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

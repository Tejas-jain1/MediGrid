import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { api } from './api/client';
import { AuthProvider, useAuth } from './context/AuthContext';
import { NotificationProvider } from './context/NotificationContext';
import Layout from './components/Layout';
import RealtimeSync from './components/RealtimeSync';
import Login from './pages/Login';
import Register from './pages/Register';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import PendingApproval from './pages/PendingApproval';
import RejectedRegistration from './pages/RejectedRegistration';
import AccountSuspended from './pages/AccountSuspended';
import Profile from './pages/Profile';
import Dashboard from './pages/Dashboard';
import AdminDashboard from './pages/AdminDashboard';
import PhcManagement from './pages/PhcManagement';
import Inventory from './pages/Inventory';
import ExpiryPrevention from './pages/ExpiryPrevention';
import Forecasting from './pages/Forecasting';
import Redistribution from './pages/Redistribution';
import PostRequirement from './pages/PostRequirement';
import PostSurplus from './pages/PostSurplus';
import MedicineExchange from './pages/MedicineExchange';
import Notifications from './pages/Notifications';
import UserManagement from './pages/UserManagement';
import Reports from './pages/Reports';

function ProtectedShell({
  children,
  scenario,
  setScenario,
  theme,
  toggleTheme,
  triggerRefresh,
  realtimeStatus,
  setRealtimeStatus,
}) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.approvalStatus === 'pending') {
    return <Navigate to="/pending-approval" replace />;
  }
  if (user.approvalStatus === 'rejected') {
    return <Navigate to="/rejected" replace />;
  }
  if (user.approvalStatus === 'suspended') {
    return <Navigate to="/suspended" replace />;
  }

  return (
    <Layout
      scenario={scenario}
      onScenarioChange={setScenario}
      onResetDemo={async () => {
        await api.resetDemo();
        triggerRefresh();
      }}
      theme={theme}
      onToggleTheme={toggleTheme}
      realtimeStatus={realtimeStatus}
    >
      <RealtimeSync onDataChange={triggerRefresh} onStatusChange={setRealtimeStatus} />
      {children}
    </Layout>
  );
}

function SuperAdminRoute({ children }) {
  const { user } = useAuth();
  if (user?.role !== 'super_admin') {
    return <Navigate to="/" replace />;
  }
  return children;
}

function AppRoutes({ scenario, setScenario, theme, toggleTheme }) {
  const { setDataSource } = useAuth();
  const [refreshKey, setRefreshKey] = useState(0);
  const [realtimeStatus, setRealtimeStatus] = useState('connecting');

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const sharedProps = {
    scenario,
    refreshKey,
    triggerRefresh,
    onDataSource: setDataSource,
  };

  return (
    <Routes>
      {/* Public Authentication & Status Routes */}
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/pending-approval" element={<PendingApproval />} />
      <Route path="/rejected" element={<RejectedRegistration />} />
      <Route path="/suspended" element={<AccountSuspended />} />

      {/* Protected Authenticated Routes */}
      <Route
        path="/*"
        element={
          <ProtectedShell
            scenario={scenario}
            setScenario={setScenario}
            theme={theme}
            toggleTheme={toggleTheme}
            triggerRefresh={triggerRefresh}
            realtimeStatus={realtimeStatus}
            setRealtimeStatus={setRealtimeStatus}
          >
            <Routes>
              <Route path="/" element={<Dashboard {...sharedProps} />} />
              <Route
                path="/admin/dashboard"
                element={
                  <SuperAdminRoute>
                    <AdminDashboard {...sharedProps} />
                  </SuperAdminRoute>
                }
              />
              <Route
                path="/admin/users"
                element={
                  <SuperAdminRoute>
                    <UserManagement {...sharedProps} />
                  </SuperAdminRoute>
                }
              />
              <Route path="/phcs" element={<PhcManagement {...sharedProps} />} />
              <Route path="/inventory" element={<Inventory {...sharedProps} defaultTab="catalog" />} />
              <Route path="/batches" element={<Inventory {...sharedProps} defaultTab="batches" />} />
              <Route path="/expiry" element={<ExpiryPrevention {...sharedProps} />} />
              <Route path="/forecasting" element={<Forecasting {...sharedProps} />} />
              <Route path="/post-requirement" element={<PostRequirement {...sharedProps} />} />
              <Route path="/post-surplus" element={<PostSurplus {...sharedProps} />} />
              <Route path="/exchange" element={<MedicineExchange {...sharedProps} />} />
              <Route path="/notifications" element={<Notifications />} />
              <Route path="/redistribution" element={<Redistribution {...sharedProps} />} />
              <Route path="/reports" element={<Reports {...sharedProps} />} />
              <Route
                path="/users"
                element={
                  <SuperAdminRoute>
                    <UserManagement {...sharedProps} />
                  </SuperAdminRoute>
                }
              />
              <Route path="/profile" element={<Profile />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ProtectedShell>
        }
      />
    </Routes>
  );
}

export default function App() {
  const [scenario, setScenario] = useState('baseline');
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('medigrid-theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
    try {
      localStorage.setItem('medigrid-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return (
    <BrowserRouter>
      <AuthProvider>
        <NotificationProvider>
          <AppRoutes
            scenario={scenario}
            setScenario={setScenario}
            theme={theme}
            toggleTheme={toggleTheme}
          />
        </NotificationProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

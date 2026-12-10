import { useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/theme-provider";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { RequireAuth } from "@/components/RequireAuth";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import HomePage from "./pages/Home.tsx";
import AuthPage from "./pages/Auth.tsx";
import VerifyPhonePage from "./pages/VerifyPhone.tsx";
import DashboardCustomerPage from "./pages/DashboardCustomer.tsx";
import DashboardAgentPage from "./pages/DashboardAgent.tsx";
import PublicBuyPage from "./pages/PublicBuy.tsx";
import MtnPackagesPage from "./pages/MtnPackagesPage.tsx";
import MtnInstantPage from "./pages/MtnInstantPage.tsx";
import PublicTrackPage from "./pages/PublicTrack.tsx";
import AdminPage from "./pages/Admin.tsx";
import AgentDashboardPage from "./pages/AgentDashboard.tsx";
import AgentStorePage from "./pages/AgentStore.tsx";
import CustomerAuthPage from "./pages/CustomerAuth.tsx";
import DashboardProfilePage from "./pages/DashboardProfile.tsx";
import PaymentCallbackPage from "./pages/PaymentCallback.tsx";
import NotFound from "./pages/NotFound.tsx";
import InvitePage from "./pages/Invite.tsx";
import SubAgentDashboardPage from "./pages/SubAgentDashboard.tsx";
import ReferralsPage from "./pages/Referrals.tsx";
import NotificationsPage from "./pages/Notifications.tsx";
import NumberVerificationPage from "./pages/NumberVerificationPage.tsx";
import SubmitNumbersPage from "./pages/SubmitNumbers.tsx";
import AdminRefundsPage from "./pages/AdminRefunds.tsx";
import SparGamePage from "./pages/SparGame.tsx";
import { PWAInstallBanner } from "./components/PWAInstallBanner.tsx";
import { DraggableThemeToggle } from "./components/ui/DraggableThemeToggle.tsx";
import { DomainRouter } from "./components/DomainRouter.tsx";
import { AgentPromoModal } from "./components/AgentPromoModal.tsx";
import { FestiveThemeController } from "./components/festive/FestiveThemeController.tsx";
import { initPwaAutoUpdate } from "./lib/pwaUpdate.ts";

const DashboardIndex = () => {
  const { roles } = useAuth();
  if (roles.includes("admin")) return <Navigate to="/admin" replace />;
  if (roles.includes("agent")) return <Navigate to="/agent" replace />;
  return <Navigate to="/dashboard/customer" replace />;
};

const RouteErrorBoundary = ({ children }: { children: React.ReactNode }) => {
  const { pathname, search } = useLocation();
  return <ErrorBoundary resetKey={`${pathname}${search}`}>{children}</ErrorBoundary>;
};

const queryClient = new QueryClient();

const App = () => {
  useEffect(() => initPwaAutoUpdate(), []);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
              <RouteErrorBoundary>
                <AuthProvider>
                  <DomainRouter>
                    <Routes>
                      <Route path="/" element={<HomePage />} />
                      <Route path="/auth" element={<AuthPage />} />
                      <Route path="/verify-phone" element={<VerifyPhonePage />} />
                      <Route path="/verify-number" element={<NumberVerificationPage />} />
                      <Route path="/submit-numbers" element={<SubmitNumbersPage />} />
                      <Route path="/buy" element={<PublicBuyPage />} />
                      <Route path="/mtn" element={<MtnPackagesPage />} />
                      <Route path="/mtn-instant" element={<MtnInstantPage />} />
                      <Route path="/track" element={<PublicTrackPage />} />
                      <Route path="/play" element={<SparGamePage />} />
                      <Route path="/play/:code" element={<SparGamePage />} />
                      <Route path="/dashboard" element={<RequireAuth><DashboardIndex /></RequireAuth>} />
                      <Route path="/dashboard/customer" element={<RequireAuth><DashboardCustomerPage /></RequireAuth>} />
                      <Route path="/dashboard/buy" element={<RequireAuth><Navigate to="/buy" replace /></RequireAuth>} />
                      <Route path="/dashboard/track" element={<RequireAuth><Navigate to="/track" replace /></RequireAuth>} />
                      <Route path="/dashboard/agent" element={<RequireAuth><DashboardAgentPage /></RequireAuth>} />
                      <Route path="/dashboard/profile" element={<RequireAuth><DashboardProfilePage /></RequireAuth>} />
                      <Route path="/dashboard/referrals" element={<RequireAuth><ReferralsPage /></RequireAuth>} />
                      <Route path="/dashboard/notifications" element={<RequireAuth><NotificationsPage /></RequireAuth>} />
                      <Route path="/admin" element={<RequireAuth role="admin"><AdminPage /></RequireAuth>} />
                      <Route path="/admin/refunds" element={<RequireAuth role="admin"><AdminRefundsPage /></RequireAuth>} />
                      <Route path="/agent" element={<RequireAuth role="agent"><AgentDashboardPage /></RequireAuth>} />
                      <Route path="/sub-agent" element={<RequireAuth role="agent"><SubAgentDashboardPage /></RequireAuth>} />
                      <Route path="/store/:slug" element={<AgentStorePage />} />
                      <Route path="/store-auth/:slug" element={<CustomerAuthPage />} />
                      <Route path="/payment/callback" element={<PaymentCallbackPage />} />
                      <Route path="/join/:ref" element={<InvitePage />} />
                      <Route path="*" element={<NotFound />} />
                    </Routes>
                    <PWAInstallBanner />
                    <DraggableThemeToggle />
                    <AgentPromoModal />
                    <FestiveThemeController />
                  </DomainRouter>
                </AuthProvider>
              </RouteErrorBoundary>
            </BrowserRouter>
          </TooltipProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
};

export default App;

import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { HeroSection } from "@/components/landing/hero-section";
import { ProofBar } from "@/components/landing/proof-bar";
import { OperationsPillars } from "@/components/landing/operations-pillars";
import { DashboardShowcase } from "@/components/landing/dashboard-showcase";
import { LangGraphSection } from "@/components/landing/langgraph-section";
import { ApprovalSandbox } from "@/components/landing/approval-sandbox";
import { RoleMatrix } from "@/components/landing/role-matrix";
import { ClosingCta } from "@/components/landing/closing-cta";

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-ivory-50">
      <Navbar />
      <main id="main-content" className="flex-1">
        <HeroSection />
        <ProofBar />
        <OperationsPillars />
        <DashboardShowcase />
        <LangGraphSection />
        <ApprovalSandbox />
        <RoleMatrix />
        <ClosingCta />
      </main>
      <Footer />
    </div>
  );
}

"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Menu, ShieldCheck } from "lucide-react";
import { UvPilotMark } from "@/components/brand/uvpilot-mark";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { href: "#platform", label: "Platform" },
  { href: "#workspace", label: "Product Tour" },
  { href: "#agents", label: "AI Agents" },
  { href: "#governance", label: "Approvals" },
  { href: "#roles", label: "Trust & Roles" },
];

export function Navbar() {
  const [scrolled, setScrolled] = React.useState(false);

  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "sticky top-0 z-40 w-full transition-all duration-300",
        scrolled
          ? "border-b border-ivory-200/90 bg-ivory-50/94 backdrop-blur-md shadow-[0_1px_12px_-6px_rgba(11,21,38,0.12)]"
          : "border-b border-transparent bg-ivory-50/80 backdrop-blur-xs"
      )}
    >
      <div className="mx-auto flex h-[66px] max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link
          href="#top"
          className="group flex min-w-0 items-center gap-2.5 focus-visible:rounded-md"
          aria-label="UvPilot-AI Home"
        >
          <UvPilotMark className="h-8 w-8 transition-transform duration-200 group-hover:scale-[1.03]" />
          <div className="flex items-baseline gap-1.5">
            <span className="font-serif text-[20px] font-medium tracking-[-0.02em] text-navy-900 sm:text-[21px]">
              UvPilot
            </span>
            <span className="font-mono text-[10px] font-semibold tracking-[0.12em] text-accent-orange uppercase">
              AI
            </span>
          </div>
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-7 lg:flex">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-[13.5px] font-medium text-ink-secondary transition-colors hover:text-navy-900"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-3 md:flex">
            <Button variant="ghost" size="sm" asChild className="h-9 px-3.5 text-[13px]">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button variant="default" size="sm" asChild className="h-9 px-4 text-[13px]">
              <Link href="#workspace">
                Explore Product Tour
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>

          <div className="lg:hidden">
          <Sheet>
            <SheetTrigger asChild>
              <button
                type="button"
                aria-label="Open navigation menu"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-ivory-200 bg-white text-navy-900 transition-colors cursor-pointer hover:bg-ivory-100"
              >
                <Menu className="h-5 w-5" />
              </button>
            </SheetTrigger>
            <SheetContent closeLabel="Close navigation menu">
              <div className="flex h-full flex-col px-6 pt-5 pb-7">
                <div className="flex items-center gap-2.5 pr-12">
                  <UvPilotMark className="h-8 w-8" />
                  <div>
                    <SheetTitle className="leading-none">
                      UvPilot{" "}
                      <span className="font-mono text-[10px] font-semibold tracking-[0.12em] text-accent-orange">
                        AI
                      </span>
                    </SheetTitle>
                    <SheetDescription className="mt-1 text-xs">
                      Business Operations Platform
                    </SheetDescription>
                  </div>
                </div>

                <div className="my-6 h-px w-full bg-ivory-200" />

                <nav aria-label="Mobile Navigation" className="flex flex-col gap-1">
                  {NAV_LINKS.map((link, index) => (
                    <SheetClose asChild key={link.href}>
                      <Link
                        href={link.href}
                        className="group flex min-h-[48px] items-center justify-between rounded-lg px-3 text-[15px] font-medium text-navy-900 transition-colors hover:bg-ivory-100"
                      >
                        <span className="flex items-center gap-3">
                          <span className="font-mono text-[10px] text-ink-muted">
                            0{index + 1}
                          </span>
                          {link.label}
                        </span>
                        <ArrowRight className="h-4 w-4 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent-orange" />
                      </Link>
                    </SheetClose>
                  ))}
                </nav>

                <div className="mt-auto space-y-4">
                  <div className="rounded-xl border border-ivory-200 bg-ivory-100/80 p-3.5">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-status-sage" />
                      <p className="text-xs leading-relaxed text-ink-secondary">
                        Public showcase with Indian sample data. No live business actions
                        are executed on this page.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    <SheetClose asChild>
                      <Button variant="default" size="lg" asChild className="w-full justify-center">
                        <Link href="/login">
                          Sign in
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </Button>
                    </SheetClose>
                    <SheetClose asChild>
                      <Button variant="outline" size="lg" asChild className="w-full justify-center">
                        <Link href="#workspace">Explore Product Tour</Link>
                      </Button>
                    </SheetClose>
                  </div>
                </div>
              </div>
            </SheetContent>
          </Sheet>
          </div>
        </div>
      </div>
    </header>
  );
}

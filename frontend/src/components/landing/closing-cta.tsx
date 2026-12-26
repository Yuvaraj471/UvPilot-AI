import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";

export function ClosingCta() {
  return (
    <section
      aria-labelledby="cta-heading"
      className="relative overflow-x-clip bg-navy-900 bg-navy-grid py-18 text-ivory-50 sm:py-22"
    >
      <div className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
        <Reveal>
          <div className="inline-flex items-center gap-2.5">
            <span className="h-[2px] w-5 bg-accent-orange-bright" aria-hidden="true" />
            <span className="font-mono text-[11px] font-medium tracking-[0.14em] text-ivory-100/75 uppercase">
              UvPilot-AI
            </span>
            <span className="h-[2px] w-5 bg-accent-orange-bright" aria-hidden="true" />
          </div>

          <h2
            id="cta-heading"
            className="mt-5 font-serif text-[32px] leading-[1.13] font-normal tracking-[-0.02em] text-ivory-50 sm:text-[44px]"
          >
            Bring calm structure to{" "}
            <em className="italic text-[#f7b185]">everyday business operations</em>.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-[15px] leading-relaxed text-ivory-100/74">
            Explore the interactive product tour or test the human approval controls above
            to see how UvPilot-AI keeps teams organized and in control.
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button variant="ivory" size="lg" asChild className="w-full sm:w-auto">
              <Link href="#workspace">
                Revisit product tour
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            <Button variant="outlineDark" size="lg" asChild className="w-full sm:w-auto">
              <Link href="#governance">Try approval demo</Link>
            </Button>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

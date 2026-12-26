"use client";

import * as React from "react";
import Script from "next/script";
import { getPublicGoogleClientId } from "@/lib/env";

interface GoogleCredentialResponse {
  credential?: string;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: GoogleCredentialResponse) => void;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              theme?: "outline" | "filled_blue" | "filled_black";
              size?: "large" | "medium" | "small";
              width?: number;
              text?: "signin_with" | "continue_with";
              shape?: "rectangular" | "pill";
            }
          ) => void;
        };
      };
    };
  }
}

interface GoogleSignInButtonProps {
  onCredential: (idToken: string) => void;
  disabled?: boolean;
}

export function GoogleSignInButton({ onCredential, disabled }: GoogleSignInButtonProps) {
  const clientId = getPublicGoogleClientId();
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [scriptLoaded, setScriptLoaded] = React.useState(false);

  React.useEffect(() => {
    if (!clientId || !scriptLoaded || !window.google || !containerRef.current) return;

    containerRef.current.innerHTML = "";
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: (response) => {
        if (response.credential) {
          onCredential(response.credential);
        }
      },
    });
    window.google.accounts.id.renderButton(containerRef.current, {
      theme: "outline",
      size: "large",
      width: Math.min(containerRef.current.offsetWidth || 360, 380),
      text: "continue_with",
      shape: "rectangular",
    });
  }, [clientId, scriptLoaded, onCredential]);

  if (!clientId) {
    return null;
  }

  return (
    <div className="space-y-3">
      <Script
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onLoad={() => setScriptLoaded(true)}
      />
      <div className="relative flex items-center py-1">
        <div className="h-px flex-1 bg-ivory-200" />
        <span className="px-3 text-[11px] font-medium text-ink-muted uppercase tracking-wider">
          or
        </span>
        <div className="h-px flex-1 bg-ivory-200" />
      </div>
      <div
        ref={containerRef}
        className={disabled ? "pointer-events-none opacity-60 flex justify-center" : "flex justify-center"}
      />
    </div>
  );
}

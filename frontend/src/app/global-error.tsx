"use client";

import * as React from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Intentionally avoid exposing internal error messages or stack traces.
  const reference = error.digest;

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px 16px",
          backgroundColor: "#fbf8f3",
          color: "#121c2d",
          fontFamily:
            "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        }}
      >
        <main
          role="alert"
          style={{
            width: "100%",
            maxWidth: "440px",
            borderRadius: "16px",
            border: "1px solid #eae2d4",
            backgroundColor: "#ffffff",
            padding: "32px",
            textAlign: "center",
            boxShadow: "0 8px 24px -12px rgba(11, 21, 38, 0.12)",
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: "11px",
              fontWeight: 600,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#9f2d2b",
            }}
          >
            Application Error
          </p>
          <h1
            style={{
              margin: "10px 0 0",
              fontSize: "24px",
              fontWeight: 600,
              color: "#102038",
            }}
          >
            Unable to render UvPilot-AI
          </h1>
          <p
            style={{
              margin: "10px 0 0",
              fontSize: "14px",
              lineHeight: 1.6,
              color: "#344156",
            }}
          >
            A critical display error occurred. Try reloading this page or
            returning to the workspace.
          </p>
          {reference && (
            <p
              style={{
                margin: "12px 0 0",
                fontSize: "11px",
                color: "#526075",
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              }}
            >
              Reference: {reference}
            </p>
          )}
          <div
            style={{
              marginTop: "24px",
              display: "flex",
              gap: "10px",
              justifyContent: "center",
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              onClick={() => reset()}
              style={{
                minHeight: "42px",
                padding: "0 18px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: "#102038",
                color: "#fbf8f3",
                fontSize: "14px",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            <a
              href="/app"
              style={{
                display: "inline-flex",
                alignItems: "center",
                minHeight: "42px",
                padding: "0 18px",
                borderRadius: "8px",
                border: "1px solid #dcd2c0",
                backgroundColor: "#ffffff",
                color: "#102038",
                fontSize: "14px",
                fontWeight: 500,
                textDecoration: "none",
              }}
            >
              Open Workspace
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}

import { useState, useEffect, useRef } from "react";
import { BrowserMultiFormatReader } from "@zxing/library";

const GRADES = {
  A: { bg: "#e6f6ec", color: "#1b7f3b", label: "Best choice" },
  B: { bg: "#eef7e3", color: "#4c8a1c", label: "Good choice" },
  C: { bg: "#fff6dd", color: "#a86a00", label: "Okay" },
  D: { bg: "#ffeedd", color: "#c2500a", label: "Think twice" },
  F: { bg: "#fde7ea", color: "#c0283d", label: "Avoid" },
};
const gradeInfo = (score) => GRADES[score] || { bg: "#eef2f5", color: "#6b7a86", label: "Unrated" };

const ACCENT = "#0b6fa4";
const INK = "#10222e";
const MUTED = "#5d6f7c";
const LINE = "#e3eaef";

const GLOBAL_CSS = `
  @keyframes trawl-spin { to { transform: rotate(360deg); } }
  @keyframes trawl-rise { from { transform: translateY(24px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
  .trawl-rise { animation: trawl-rise .28s ease-out; }
  .trawl-btn { transition: transform .08s ease, opacity .15s ease; }
  .trawl-btn:active { transform: scale(0.98); opacity: .92; }
`;

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif';

function Logo({ size = 28, color = ACCENT }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M3 16c4-7 10-9 16-6 3 1.5 5 3.5 7 6-2 2.5-4 4.5-7 6-6 3-12 1-16-6z" fill={color} />
      <path d="M26 16l4-5v10l-4-5z" fill={color} />
      <circle cx="10" cy="14" r="1.6" fill="#fff" />
    </svg>
  );
}

function Fact({ label, value }) {
  if (!value) return null;
  return (
    <div style={{ background: "#f5f8fa", borderRadius: "12px", padding: "10px 12px", minWidth: 0 }}>
      <div style={{ fontSize: "11px", letterSpacing: "0.04em", textTransform: "uppercase", color: MUTED, marginBottom: "3px" }}>{label}</div>
      <div style={{ fontSize: "14px", fontWeight: 600, color: INK, lineHeight: 1.3, overflowWrap: "anywhere" }}>{value}</div>
    </div>
  );
}

export default function App() {
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [lastBarcode, setLastBarcode] = useState(null);
  const [labelMode, setLabelMode] = useState(false);
  const [labelThanks, setLabelThanks] = useState(false);
  const videoRef = useRef(null);

  useEffect(() => {
    if (!scanning) return;
    const reader = new BrowserMultiFormatReader();

    reader.decodeFromVideoDevice(null, videoRef.current, (res, err) => {
      if (res) handleBarcode(res.getText());
    }).catch(() => {
      setError("Camera access denied. Please allow camera access to scan barcodes.");
      setScanning(false);
    });

    return () => reader.reset();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanning]);

  async function handleBarcode(barcode) {
    if (loading) return;
    setScanning(false);
    setLoading(true);
    setResult(null);
    setLastBarcode(barcode);

    try {
      const res = await fetch(`https://trawl-production-1443.up.railway.app/scan/${barcode}`);
      const data = await res.json();
      if (data.error === "not_found") {
        setLabelMode(true);
        setLoading(false);
        return;
      }
      setResult(data);
    } catch (e) {
      setResult({ error: "something_wrong", message: "Something went wrong. Try again." });
    }
    setLoading(false);
  }

  async function handleLabelPhoto(e) {
    const file = e.target.files[0];
    if (!file || !lastBarcode) return;
    setLabelMode(false);
    setLoading(true);

    const reader = new FileReader();
    reader.onload = async (ev) => {
      const base64 = ev.target.result.split(",")[1];
      try {
        const res = await fetch("https://trawl-production-1443.up.railway.app/scan-label", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ barcode: lastBarcode, image: base64 })
        });
        const data = await res.json();
        setResult(data);
        setLabelThanks(true);
      } catch (e) {
        setResult({ error: "something_wrong", message: "Something went wrong. Try again." });
      }
      setLoading(false);
    };
    reader.readAsDataURL(file);
  }

  async function handleCheckout() {
    const res = await fetch("https://trawl-production-1443.up.railway.app/create-checkout-session", { method: "POST" });
    const data = await res.json();
    window.location.href = data.url;
  }

  function reset() {
    setResult(null);
    setError(null);
    setScanning(false);
    setLabelMode(false);
    setLastBarcode(null);
    setLabelThanks(false);
  }

  const score = result?.sustainability_score;
  const grade = gradeInfo(score);

  const cameraOn = scanning || loading;
  const primaryBtn = { background: ACCENT, color: "#fff", border: "none", padding: "16px 28px", borderRadius: "14px", fontSize: "17px", fontWeight: 700, cursor: "pointer", width: "100%", fontFamily: FONT };
  const darkBtn = { ...primaryBtn, background: INK };

  return (
    <div style={{ height: "100vh", background: cameraOn ? "#000" : "#f4f8fb", fontFamily: FONT, color: INK, display: "flex", flexDirection: "column", position: "relative", overflow: "hidden" }}>
      <style>{GLOBAL_CSS}</style>

      {/* Header */}
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 20, padding: "14px 18px", display: "flex", alignItems: "center", pointerEvents: "none" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", background: cameraOn ? "rgba(255,255,255,0.92)" : "transparent", padding: cameraOn ? "6px 12px" : "0", borderRadius: "999px" }}>
          <Logo size={22} />
          <span style={{ fontWeight: 800, fontSize: "18px", color: INK, letterSpacing: "-0.01em" }}>Trawl</span>
        </div>
      </div>

      {/* Camera */}
      <video ref={videoRef} playsInline muted style={{ width: "100%", height: "100%", objectFit: "cover", display: cameraOn ? "block" : "none" }} />

      {/* Landing */}
      {!scanning && !result && !loading && !error && !labelMode && (
        <div className="trawl-rise" style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: 10, padding: "28px", textAlign: "center" }}>
          <div style={{ width: "88px", height: "88px", borderRadius: "28px", background: "#fff", boxShadow: "0 10px 30px rgba(11,111,164,0.15)", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: "28px" }}>
            <Logo size={52} />
          </div>
          <h1 style={{ fontSize: "30px", fontWeight: 800, lineHeight: 1.15, letterSpacing: "-0.02em", margin: "0 0 10px", maxWidth: "320px" }}>Know what's behind your seafood</h1>
          <p style={{ color: MUTED, fontSize: "16px", lineHeight: 1.5, margin: "0 0 36px", maxWidth: "300px" }}>
            Scan a barcode to see how it was caught and what that means for the ocean.
          </p>
          <div style={{ width: "100%", maxWidth: "320px" }}>
            <button className="trawl-btn" onClick={() => setScanning(true)} style={primaryBtn}>Scan a barcode</button>
          </div>
          <p style={{ position: "absolute", bottom: "22px", left: 0, right: 0, color: "#8a99a5", fontSize: "12px", margin: 0 }}>
            Ratings are estimates based on product data.
          </p>
        </div>
      )}

      {/* Viewfinder */}
      {scanning && (
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: 5, background: "rgba(0,0,0,0.25)" }}>
          <div style={{ width: "260px", height: "170px", position: "relative" }}>
            {[["top", "left"], ["top", "right"], ["bottom", "left"], ["bottom", "right"]].map(([v, h], i) => (
              <div key={i} style={{ position: "absolute", [v]: 0, [h]: 0, width: "30px", height: "30px", borderTop: v === "top" ? "4px solid #fff" : "none", borderBottom: v === "bottom" ? "4px solid #fff" : "none", borderLeft: h === "left" ? "4px solid #fff" : "none", borderRight: h === "right" ? "4px solid #fff" : "none", borderRadius: v === "top" && h === "left" ? "10px 0 0 0" : v === "top" ? "0 10px 0 0" : h === "left" ? "0 0 0 10px" : "0 0 10px 0" }} />
            ))}
          </div>
          <p style={{ color: "#fff", fontSize: "15px", marginTop: "26px", textShadow: "0 1px 6px rgba(0,0,0,0.5)" }}>Point at a seafood barcode</p>
          <button className="trawl-btn" onClick={() => setScanning(false)} style={{ marginTop: "14px", background: "rgba(255,255,255,0.92)", color: INK, border: "none", padding: "11px 24px", borderRadius: "999px", fontSize: "14px", fontWeight: 600, cursor: "pointer", fontFamily: FONT }}>
            Cancel
          </button>
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 15, background: "rgba(244,248,251,0.94)" }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ width: "44px", height: "44px", border: `4px solid ${LINE}`, borderTopColor: ACCENT, borderRadius: "50%", animation: "trawl-spin 0.8s linear infinite", margin: "0 auto 18px" }} />
            <div style={{ fontSize: "17px", fontWeight: 700, marginBottom: "4px" }}>Checking this product</div>
            <div style={{ color: MUTED, fontSize: "14px" }}>Looking up sustainability data</div>
          </div>
        </div>
      )}

      {/* Error */}
      {error && (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 10, padding: "24px" }}>
          <div className="trawl-rise" style={{ background: "#fff", borderRadius: "20px", padding: "26px", textAlign: "center", boxShadow: "0 10px 30px rgba(16,34,46,0.1)", maxWidth: "340px", width: "100%" }}>
            <p style={{ color: INK, lineHeight: 1.5, margin: "0 0 18px" }}>{error}</p>
            <button className="trawl-btn" onClick={reset} style={darkBtn}>Try again</button>
          </div>
        </div>
      )}

      {/* Label photo fallback */}
      {labelMode && !loading && (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 10, padding: "24px" }}>
          <div className="trawl-rise" style={{ background: "#fff", borderRadius: "24px", padding: "28px 24px", textAlign: "center", width: "100%", maxWidth: "340px", boxShadow: "0 10px 30px rgba(16,34,46,0.1)" }}>
            <div style={{ fontSize: "34px", marginBottom: "10px" }}>📷</div>
            <h2 style={{ fontSize: "20px", fontWeight: 800, margin: "0 0 8px" }}>New to Trawl</h2>
            <p style={{ color: MUTED, fontSize: "14px", lineHeight: 1.5, margin: "0 0 22px" }}>
              We don't have this product yet. Photograph it with its packaging and we'll analyze it and save it for future scans.
            </p>
            <label className="trawl-btn" style={{ display: "block", ...primaryBtn, boxSizing: "border-box", marginBottom: "10px", fontSize: "16px", padding: "15px" }}>
              Photograph product + packaging
              <input type="file" accept="image/*" capture="environment" onChange={handleLabelPhoto} style={{ display: "none" }} />
            </label>
            <button onClick={reset} style={{ background: "none", border: "none", color: MUTED, fontSize: "14px", cursor: "pointer", padding: "8px", fontFamily: FONT }}>
              Skip
            </button>
          </div>
        </div>
      )}

      {/* Result */}
      {result && !loading && (
        <div className="trawl-rise" style={{ position: "absolute", bottom: 0, left: 0, right: 0, zIndex: 10, background: "#fff", borderRadius: "26px 26px 0 0", padding: "14px 20px calc(20px + env(safe-area-inset-bottom))", maxHeight: "86vh", overflowY: "auto", boxShadow: "0 -10px 40px rgba(16,34,46,0.12)" }}>
          <div style={{ width: "40px", height: "4px", background: LINE, borderRadius: "2px", margin: "0 auto 18px" }} />

          {labelThanks && (
            <div style={{ background: "#e6f6ec", borderRadius: "12px", padding: "11px 14px", marginBottom: "16px", textAlign: "center" }}>
              <span style={{ fontSize: "14px", color: "#1b7f3b", fontWeight: 600 }}>🌊 Thank you for helping build our database!</span>
            </div>
          )}

          {result.error === "limit_reached" ? (
            <div style={{ textAlign: "center", padding: "12px 4px" }}>
              <div style={{ fontSize: "32px", marginBottom: "10px" }}>🔒</div>
              <p style={{ fontWeight: 800, fontSize: "18px", margin: "0 0 8px" }}>Daily limit reached</p>
              <p style={{ color: MUTED, fontSize: "14px", lineHeight: 1.5, margin: "0 0 20px" }}>{result.message}</p>
              <button className="trawl-btn" onClick={handleCheckout} style={primaryBtn}>Unlock unlimited — $5</button>
            </div>
          ) : result.error ? (
            <div style={{ textAlign: "center", padding: "12px 4px" }}>
              <p style={{ color: MUTED, lineHeight: 1.5, margin: "0 0 16px" }}>{result.message}</p>
              <button className="trawl-btn" onClick={reset} style={darkBtn}>Try again</button>
            </div>
          ) : (
            <>
              {/* Grade hero */}
              <div style={{ display: "flex", alignItems: "center", gap: "16px", marginBottom: "18px" }}>
                <div style={{ width: "76px", height: "76px", borderRadius: "22px", background: grade.bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <span style={{ fontSize: "40px", fontWeight: 800, color: grade.color, lineHeight: 1 }}>{score || "?"}</span>
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "inline-block", fontSize: "12px", fontWeight: 700, color: grade.color, background: grade.bg, padding: "3px 10px", borderRadius: "999px", marginBottom: "6px" }}>{grade.label}</div>
                  <div style={{ fontWeight: 800, fontSize: "18px", lineHeight: 1.25, letterSpacing: "-0.01em", overflowWrap: "anywhere" }}>{result.product_name}</div>
                  {result.brand && <div style={{ color: MUTED, fontSize: "14px", marginTop: "2px" }}>{result.brand}</div>}
                </div>
              </div>

              {/* Facts */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginBottom: "18px" }}>
                <Fact label="Species" value={result.species} />
                <Fact label="Fishing method" value={result.fishing_method} />
                <Fact label="Origin" value={result.origin_country} />
                <Fact label="Certifications" value={result.certifications} />
              </div>

              {/* Impact */}
              <div style={{ fontSize: "12px", letterSpacing: "0.04em", textTransform: "uppercase", color: MUTED, marginBottom: "6px" }}>Environmental impact</div>
              <div style={{ fontSize: "15px", lineHeight: 1.65, color: "#24373f", marginBottom: "18px" }}>
                {result.environmental_impact}
              </div>

              {/* Confidence note */}
              {result.confidence && (
                <div style={{ display: "flex", gap: "10px", alignItems: "flex-start", background: "#f5f8fa", borderRadius: "12px", padding: "12px 14px", marginBottom: "16px" }}>
                  <span style={{ fontSize: "14px" }}>ℹ️</span>
                  <div style={{ fontSize: "13px", lineHeight: 1.5, color: MUTED }}>
                    <b style={{ color: INK, textTransform: "capitalize" }}>{result.confidence} confidence.</b> This rating is an AI estimate from the product's details, not an audited score.
                  </div>
                </div>
              )}

              {result.cached && (
                <div style={{ fontSize: "12px", color: "#8a99a5", marginBottom: "12px" }}>
                  ⚡ Instant result · Last updated {result.last_updated?.split("T")[0]}
                </div>
              )}

              {result.scans_remaining !== undefined && result.scans_remaining <= 3 && (
                <p style={{ color: MUTED, fontSize: "13px", margin: "0 0 12px" }}>
                  {result.scans_remaining} free {result.scans_remaining === 1 ? "scan" : "scans"} remaining today.
                </p>
              )}

              <button className="trawl-btn" onClick={reset} style={darkBtn}>Scan another</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

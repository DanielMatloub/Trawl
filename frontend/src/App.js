import { useState, useEffect, useRef } from "react";
import { StaticPage, FooterLinks, pageFromHash } from "./pages";
import { BrowserMultiFormatReader, BarcodeFormat, DecodeHintType } from "@zxing/library";
import { normalizeBarcode } from "./barcode";
import CanCover from "./CanCover";

const IMPACT = {
  A: { level: 1, label: "Low impact", color: "#0e7c86", bg: "#e3f3f4" },
  B: { level: 2, label: "Low to moderate impact", color: "#2f8a8c", bg: "#e6f3f2" },
  C: { level: 3, label: "Moderate impact", color: "#a87a14", bg: "#fbf3df" },
  D: { level: 4, label: "High impact", color: "#b95a22", bg: "#fbece2" },
  F: { level: 5, label: "Very high impact", color: "#a23a3a", bg: "#f8e6e6" },
};
const gradeInfo = (score) => IMPACT[score] || { level: 0, label: "Impact unknown", color: "#6b7a86", bg: "#eef2f5" };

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
  @keyframes trawl-fade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes trawl-shimmer { 0% { background-position: -400px 0; } 100% { background-position: 400px 0; } }
  @keyframes trawl-scan { 0%,100% { top: 8%; } 50% { top: 88%; } }
  .trawl-fade { animation: trawl-fade .22s ease-out; }
  .trawl-skel { background: linear-gradient(90deg, #e9eff3 0%, #f6f9fb 50%, #e9eff3 100%); background-size: 800px 100%; animation: trawl-shimmer 1.4s linear infinite; border-radius: 12px; }
  .trawl-scanline { animation: trawl-scan 2.2s ease-in-out infinite; }
  @media (prefers-reduced-motion: reduce) { .trawl-rise, .trawl-fade, .trawl-skel, .trawl-scanline { animation: none; } }
`;

const FONT = '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif';
const HEAD = '"Fraunces", Georgia, "Times New Roman", serif';

const API = process.env.REACT_APP_API_URL || "https://trawl-production-1443.up.railway.app";
const GRADE_NOTES = {
  low_transparency: ["Low transparency", "The product details don't say how it was caught or where it came from, so we rate it low until more is known."],
  typical_method: ["Method assumed", "The label doesn't say how it was caught, so we used the usual method for this species."],
  species_cap: ["Rating capped", "This species is under pressure, so the rating can't go higher."],
  species_override: ["Rating set low", "This species is heavily threatened, so it always gets the lowest rating."],
};
const DEV_STORAGE = "trawl_dev_key";
function initDevKey() {
  try {
    const url = new URL(window.location.href);
    const q = url.searchParams.get("dev");
    if (q !== null) {
      if (q === "off") localStorage.removeItem(DEV_STORAGE);
      else localStorage.setItem(DEV_STORAGE, q);
      url.searchParams.delete("dev");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    }
    return localStorage.getItem(DEV_STORAGE) || "";
  } catch (e) {
    return "";
  }
}
const DEV_KEY = initDevKey();
const UNLOCK_STORAGE = "trawl_unlock_token";
function getAuthHeaders() {
  const h = DEV_KEY ? { "x-dev-key": DEV_KEY } : {};
  try {
    const t = localStorage.getItem(UNLOCK_STORAGE);
    if (t) h["x-unlock-token"] = t;
  } catch (e) {}
  return h;
}

const HISTORY_KEY = "trawl_history_v1";
const TUTORIAL_KEY = "trawl_tutorial_seen_v1";
const TUTORIAL_STEPS = [
  { title: "Aim at the barcode", text: "Hold your phone steady over a seafood barcode and Trawl reads it automatically." },
  { title: "Read the ocean impact", text: "The meter shows how hard a product is on the ocean, from low impact to very high." },
  { title: "Spot something wrong?", text: "Ratings are AI estimates. Tap Wrong info? on any result and we'll take a look." },
];
const BAR_W = [3, 1, 2, 1, 4, 1, 1, 3, 2, 1, 3, 1, 2, 4, 1, 2];
const METER_COLORS = ["#0e7c86", "#4aa3a8", "#d9a441", "#d2722f", "#b3412a"];
const METER_PICK = [1, 4, 7, 10, 13];
const BAR_POS = (() => {
  let x = 0;
  const p = BAR_W.map((w) => { const o = { x, w: w * 3 }; x += w * 3 + 3; return o; });
  const off = (300 - (x - 3)) / 2;
  return p.map((o) => ({ x: o.x + off, w: o.w }));
})();
const TUT_CSS = `
  .tut-bar{position:absolute;transition:left .7s cubic-bezier(.65,0,.35,1),top .7s cubic-bezier(.65,0,.35,1),width .7s cubic-bezier(.65,0,.35,1),height .7s cubic-bezier(.65,0,.35,1),background .5s,opacity .45s,border-radius .7s}
  .tut-frame{position:absolute;left:12px;top:8px;width:276px;height:118px;opacity:0;transform:scale(1.18);transition:opacity .35s,transform .35s}
  .tut-frame.on{opacity:1;transform:scale(1);animation:tut-lock .8s cubic-bezier(.2,.8,.2,1),tut-pulse 1.6s .8s ease-in-out infinite}
  @keyframes tut-lock{from{opacity:0;transform:scale(1.22)}to{opacity:1;transform:scale(1)}}
  @keyframes tut-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.025)}}
  .tut-c{position:absolute;width:26px;height:26px;border:0 solid #1D9E75}
  .tut-pill{position:absolute;left:50%;top:92px;transform:translate(-50%,16px);opacity:0;transition:opacity .5s .35s,transform .5s .35s;border:1px solid #dbe5ec;border-radius:999px;padding:8px 18px;font-size:14px;font-weight:600;color:#5b6b78;background:#fff;white-space:nowrap}
  .tut-pill.on{opacity:1;transform:translate(-50%,0)}
  .tut-tap{position:absolute;left:50%;top:106px;width:14px;height:14px;margin-left:-7px;border-radius:50%;border:2px solid #378ADD;opacity:0}
  .tut-tap.on{animation:tut-tap 1.4s 1.1s ease-out infinite}
  @keyframes tut-tap{0%{transform:scale(.4);opacity:.9}80%,100%{transform:scale(3);opacity:0}}
  @media (prefers-reduced-motion:reduce){.tut-bar,.tut-pill,.tut-frame{transition:none}.tut-frame.on,.tut-tap.on{animation:none}}
`;
function TutorialStage({ step }) {
  const bars = BAR_POS.map((p, i) => {
    const s = { left: p.x, top: 28, width: p.w, height: 70, background: INK, opacity: i % 2 === 0 ? 1 : 0, borderRadius: 1 };
    if (step > 0) {
      const j = METER_PICK.indexOf(i);
      const top = step === 1 ? 58 : 20;
      const h = step === 1 ? 20 : 14;
      if (j >= 0) {
        Object.assign(s, { left: 8 + j * 57, top, width: 52, height: h, background: METER_COLORS[j], opacity: j < 3 ? 1 : 0.3, borderRadius: 6 });
      } else {
        const c = Math.min(4, Math.round(i / 3.2));
        Object.assign(s, { left: 8 + c * 57 + 26, top: top + h / 2, width: 0, height: 0, opacity: 0 });
      }
    }
    return <div key={i} className="tut-bar" style={s} />;
  });
  const corner = (pos, b) => <i className="tut-c" style={{ ...pos, ...b }} />;
  return (
    <div aria-hidden="true" style={{ position: "relative", width: "300px", height: "150px", margin: "0 auto 6px", maxWidth: "100%" }}>
      <style>{TUT_CSS}</style>
      {bars}
      <div className={"tut-frame" + (step === 0 ? " on" : "")}>
        {corner({ left: 0, top: 0 }, { borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 8 })}
        {corner({ right: 0, top: 0 }, { borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 8 })}
        {corner({ left: 0, bottom: 0 }, { borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 8 })}
        {corner({ right: 0, bottom: 0 }, { borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 8 })}
      </div>
      <div className={"tut-pill" + (step === 2 ? " on" : "")}>Wrong info?</div>
      <div className={"tut-tap" + (step === 2 ? " on" : "")} />
    </div>
  );
}
function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch (e) {
    return [];
  }
}

function Logo({ size = 28, color = ACCENT }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 6 L29 16 L4 26 Z" />
      <path d="M4 12 L21.5 19 M4 18 L14 22 M4 20 L21.5 13 M4 14 L14 10" />
    </svg>
  );
}

function Fact({ label, value, wide }) {
  if (!value) return null;
  return (
    <div style={{ background: "#f5f8fa", borderRadius: "12px", padding: "10px 12px", minWidth: 0, gridColumn: wide ? "1 / -1" : undefined }}>
      <div style={{ fontSize: "11px", letterSpacing: "0.04em", textTransform: "uppercase", color: MUTED, marginBottom: "3px" }}>{label}</div>
      <div style={{ fontSize: "14px", fontWeight: 600, color: INK, lineHeight: 1.3, overflowWrap: "anywhere" }}>{value}</div>
    </div>
  );
}

export default function App() {
  const [page, setPage] = useState(() => pageFromHash(window.location.hash));
  const [showTutorial, setShowTutorial] = useState(false);
  const [tutStep, setTutStep] = useState(0);
  const [tutScan, setTutScan] = useState(false);
  useEffect(() => {
    const onHash = () => { setPage(pageFromHash(window.location.hash)); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [lastBarcode, setLastBarcode] = useState(null);
  const [labelMode, setLabelMode] = useState(false);
  const [labelThanks, setLabelThanks] = useState(false);
  const [showMethod, setShowMethod] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [manualError, setManualError] = useState("");
  const [slow, setSlow] = useState(false);
  const [hint, setHint] = useState(false);
  const [box, setBox] = useState(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [shareMsg, setShareMsg] = useState("");
  const [history, setHistory] = useState(loadHistory);
  const [banner, setBanner] = useState("");
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState(null);
  const [reportNote, setReportNote] = useState("");
  const [reportState, setReportState] = useState("idle"); // idle | sending | done | error
  const videoRef = useRef(null);
  const audioRef = useRef(null);
  const busyRef = useRef(false);

  useEffect(() => {
    // Returning from Stripe Checkout: verify the payment and save the unlock token.
    try {
      const url = new URL(window.location.href);
      const pay = url.searchParams.get("payment");
      if (!pay) return;
      const sid = url.searchParams.get("session_id");
      url.searchParams.delete("payment");
      url.searchParams.delete("session_id");
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      if (pay === "cancelled") {
        setBanner("Checkout cancelled. You haven't been charged.");
      } else if (pay === "success" && sid) {
        setBanner("Confirming your payment…");
        fetch(`${API}/claim-session`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ session_id: sid })
        })
          .then((r) => r.json())
          .then((d) => {
            if (d.token) {
              try { localStorage.setItem(UNLOCK_STORAGE, d.token); } catch (e) {}
              setBanner("You're unlocked. Enjoy unlimited scans.");
            } else {
              setBanner("We couldn't confirm your payment. If you were charged, email us and we'll sort it out.");
            }
          })
          .catch(() => setBanner("We couldn't confirm your payment. Please reload this page."));
      }
    } catch (e) {}
  }, []);

  useEffect(() => {
    try {
      const code = new URLSearchParams(window.location.search).get("scan");
      if (code && /^\d{8,14}$/.test(code)) {
        window.history.replaceState(null, "", window.location.pathname + window.location.hash);
        handleBarcode(code);
      }
    } catch (e) {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!scanning) return;
    const SETTLE_MS = 700;   // let the camera focus and expose before trusting any read
    const CONFIRM_READS = 2; // the same code must be read this many times in a row
    const HOLD_MS = 450;     // show the green box this long before moving on
    const startedAt = Date.now();
    let locked = false;
    let streak = { code: null, count: 0, first: 0, last: 0 };
    let clearBoxTimer = null;
    let goTimer = null;
    setBox(null);
    setHint(false);
    const hintTimer = setTimeout(() => setHint(true), 8000);

    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]);
    hints.set(DecodeHintType.TRY_HARDER, true);
    const reader = new BrowserMultiFormatReader(hints, 120);

    // Map the barcode's position in the video frame to screen pixels (the video is object-fit: cover).
    function boxFor(res) {
      try {
        const v = videoRef.current;
        const pts = res.getResultPoints ? res.getResultPoints() : [];
        if (!v || !v.videoWidth || !pts || !pts.length) return null;
        const r = v.getBoundingClientRect();
        const pr = v.parentElement.getBoundingClientRect();
        const sc = Math.max(r.width / v.videoWidth, r.height / v.videoHeight);
        const ox = (r.width - v.videoWidth * sc) / 2 + (r.left - pr.left);
        const oy = (r.height - v.videoHeight * sc) / 2 + (r.top - pr.top);
        const xs = pts.map((q) => q.getX() * sc + ox);
        const ys = pts.map((q) => q.getY() * sc + oy);
        const w = Math.max(Math.max(...xs) - Math.min(...xs), 70) * 1.2;
        const h = Math.max(w * 0.6, Math.max(...ys) - Math.min(...ys) + 30);
        const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
        const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
        return { x: cx - w / 2, y: cy - h / 2, w, h, locked: false };
      } catch (e) { return null; }
    }

    reader.decodeFromVideoDevice(null, videoRef.current, (res) => {
      if (!res || locked) return;
      const now = Date.now();
      if (now - startedAt < SETTLE_MS) return;
      const n = normalizeBarcode(res.getText());
      if (!n.valid) return; // a misread (bad check digit): keep looking
      if (streak.code === n.code && now - streak.last < 900) {
        streak.count += 1;
        streak.last = now;
      } else {
        streak = { code: n.code, count: 1, first: now, last: now };
      }
      const b = boxFor(res);
      if (b) setBox(b);
      clearTimeout(clearBoxTimer);
      clearBoxTimer = setTimeout(() => setBox(null), 700);
      if (streak.count >= CONFIRM_READS && now - streak.first >= 250) {
        locked = true;
        clearTimeout(clearBoxTimer);
        setBox((cur) => (cur ? { ...cur, locked: true } : cur));
        scanFeedback();
        goTimer = setTimeout(() => handleBarcode(n.code, { silent: true }), HOLD_MS);
      }
    }).catch(() => {
      setError("Camera access denied. Please allow camera access to scan barcodes.");
      setScanning(false);
    });

    return () => {
      clearTimeout(hintTimer);
      clearTimeout(clearBoxTimer);
      clearTimeout(goTimer);
      setBox(null);
      reader.reset();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanning]);

  function saveHistory(barcode, data) {
    if (!barcode || !data || data.error || !data.product_name) return;
    const entry = { barcode, name: data.product_name, brand: data.brand || "", score: data.sustainability_score, ts: Date.now(), result: data };
    const next = [entry, ...history.filter((h) => h.barcode !== barcode)].slice(0, 20);
    setHistory(next);
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)); } catch (e) {}
  }

  function clearHistory() {
    setHistory([]);
    try { localStorage.removeItem(HISTORY_KEY); } catch (e) {}
  }

  function openHistory(h) {
    setLastBarcode(h.barcode);
    setLabelThanks(false);
    setResult({ ...h.result, cached: true, scans_remaining: undefined });
  }

  function checkTorch() {
    try {
      const track = videoRef.current && videoRef.current.srcObject && videoRef.current.srcObject.getVideoTracks()[0];
      const caps = track && track.getCapabilities ? track.getCapabilities() : null;
      setTorchSupported(!!(caps && caps.torch));
    } catch (e) {}
  }

  async function toggleTorch() {
    try {
      const track = videoRef.current.srcObject.getVideoTracks()[0];
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch (e) {}
  }

  function scanAnother() {
    reset();
    setTorchOn(false);
    setTorchSupported(false);
    ensureAudio();
    setScanning(true);
  }

  function submitManual() {
    const n = normalizeBarcode(manualCode);
    if (!n.valid) {
      setManualError([8, 12, 13, 14].includes(n.code.length)
        ? "That number doesn't pass the barcode check. Double-check the digits."
        : "Barcodes have 8, 12, 13 or 14 digits. Check the number printed under the barcode.");
      return;
    }
    setShowManual(false);
    setManualCode("");
    setManualError("");
    handleBarcode(n.code);
  }

  async function shareResult() {
    const info = gradeInfo(result.sustainability_score);
    const text = `${result.product_name}: ${info.label.toLowerCase()} for the ocean (AI estimate). Caught by ${result.fishing_method || "an unknown method"}. Checked with Trawl.`;
    const shareUrl = /^\d{8,14}$/.test(lastBarcode || "") ? `${window.location.origin}/p/${lastBarcode}` : window.location.origin;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Trawl", text, url: shareUrl });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(`${text} ${shareUrl}`);
        setShareMsg("Copied!");
        setTimeout(() => setShareMsg(""), 2000);
      }
    } catch (e) {}
  }

  function ensureAudio() {
    try {
      if (!audioRef.current) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) audioRef.current = new AC();
      }
      if (audioRef.current && audioRef.current.state === "suspended") audioRef.current.resume();
    } catch (e) {}
  }

  function scanFeedback() {
    try {
      if (navigator.vibrate) navigator.vibrate(40);
      const ctx = audioRef.current;
      if (ctx) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "sine";
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.14);
        o.connect(g);
        g.connect(ctx.destination);
        o.start();
        o.stop(ctx.currentTime + 0.15);
      }
    } catch (e) {}
  }

  async function handleBarcode(barcode, opts = {}) {
    if (busyRef.current) return;
    busyRef.current = true;
    if (!opts.silent) scanFeedback();
    setScanning(false);
    setLoading(true);
    setSlow(false);
    setResult(null);
    setLastBarcode(barcode);

    const slowTimer = setTimeout(() => setSlow(true), 8000);
    const ctrl = new AbortController();
    const abortTimer = setTimeout(() => ctrl.abort(), 45000);
    try {
      const res = await fetch(`${API}/scan/${barcode}`, { headers: getAuthHeaders(), signal: ctrl.signal });
      let data = null;
      try { data = await res.json(); } catch (e) {}
      if (!data) {
        setResult({ error: "network", retry: true, message: "We couldn't get an answer from the server. Check your connection and retry." });
      } else if (data.error === "not_found") {
        setLabelMode(true);
      } else if (data.error === "analysis_failed") {
        setResult({ ...data, retry: true });
      } else {
        setResult(data);
        saveHistory(barcode, data);
      }
    } catch (e) {
      setResult({
        error: "network",
        retry: true,
        message: e && e.name === "AbortError"
          ? "This is taking longer than usual. Retry in a moment."
          : "We couldn't reach the server. Check your connection and retry."
      });
    }
    clearTimeout(slowTimer);
    clearTimeout(abortTimer);
    setSlow(false);
    setLoading(false);
    busyRef.current = false;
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
        const res = await fetch(`${API}/scan-label`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify({ barcode: lastBarcode, image: base64 })
        });
        const data = await res.json();
        setResult(data);
        saveHistory(lastBarcode, data);
        setLabelThanks(!data.error);
      } catch (e) {
        setResult({ error: "something_wrong", message: "Something went wrong. Try again." });
      }
      setLoading(false);
    };
    reader.readAsDataURL(file);
  }

  async function handleCheckout() {
    try {
      const res = await fetch(`${API}/create-checkout-session`, { method: "POST" });
      const data = await res.json();
      if (!data.url) throw new Error("no url");
      window.location.href = data.url;
    } catch (e) {
      setResult({ error: "something_wrong", message: "Couldn't start checkout. Please try again." });
    }
  }

  async function submitReport() {
    if (!reportReason || !lastBarcode) return;
    setReportState("sending");
    try {
      const res = await fetch(`${API}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ barcode: lastBarcode, reason: reportReason, note: reportNote.trim() })
      });
      const data = await res.json();
      setReportState(data.ok ? "done" : "error");
    } catch (e) {
      setReportState("error");
    }
  }

  function closeReport() {
    setShowReport(false);
    setReportReason(null);
    setReportNote("");
    setReportState("idle");
  }

  function reset() {
    setResult(null);
    setError(null);
    setScanning(false);
    setLabelMode(false);
    setLastBarcode(null);
    setLabelThanks(false);
    setShowMethod(false);
    setShowManual(false);
    closeReport();
  }

  const score = result?.sustainability_score;
  const grade = gradeInfo(score);

  if (page) return <StaticPage page={page} api={API} />;

  function beginScan() {
    ensureAudio();
    setTorchOn(false);
    setTorchSupported(false);
    setScanning(true);
  }
  function startScan() {
    let seen = true;
    try { seen = !!localStorage.getItem(TUTORIAL_KEY); } catch (e) {}
    if (seen) return beginScan();
    setTutStep(0);
    setTutScan(true);
    setShowTutorial(true);
  }
  function openTutorial() {
    setTutStep(0);
    setTutScan(false);
    setShowTutorial(true);
  }
  function closeTutorial() {
    try { localStorage.setItem(TUTORIAL_KEY, "1"); } catch (e) {}
    setShowTutorial(false);
    if (tutScan) beginScan();
  }
  const cameraOn = scanning || loading;
  const primaryBtn = { background: ACCENT, color: "#fff", border: "none", padding: "16px 28px", borderRadius: "14px", fontSize: "17px", fontWeight: 700, cursor: "pointer", width: "100%", fontFamily: FONT };
  const darkBtn = { ...primaryBtn, background: INK };

  return (
    <div style={{ height: "100vh", background: cameraOn ? "#000" : "#f4f8fb", fontFamily: FONT, color: INK, display: "flex", flexDirection: "column", position: "relative", overflow: "hidden" }}>
      <style>{GLOBAL_CSS}</style>
      {showTutorial && (
        <div role="dialog" aria-modal="true" aria-label="How Trawl works" style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(13,43,62,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }}>
          <div className="trawl-rise" style={{ background: "#fff", borderRadius: "22px", padding: "22px 20px 20px", width: "100%", maxWidth: "360px", textAlign: "center", boxShadow: "0 20px 60px rgba(0,0,0,0.3)" }}>
            <TutorialStage step={tutStep} />
            <div style={{ fontSize: "12px", letterSpacing: "0.05em", textTransform: "uppercase", color: MUTED, marginBottom: "6px" }}>Step {tutStep + 1} of {TUTORIAL_STEPS.length}</div>
            <h2 style={{ fontFamily: HEAD, fontSize: "21px", margin: "0 0 8px", letterSpacing: "-0.02em" }}>{TUTORIAL_STEPS[tutStep].title}</h2>
            <p style={{ color: MUTED, fontSize: "15px", lineHeight: 1.5, margin: "0 0 18px" }}>{TUTORIAL_STEPS[tutStep].text}</p>
            <div style={{ display: "flex", justifyContent: "center", gap: "6px", marginBottom: "16px" }}>
              {TUTORIAL_STEPS.map((s, i) => <span key={i} style={{ width: "7px", height: "7px", borderRadius: "50%", background: i === tutStep ? ACCENT : LINE }} />)}
            </div>
            <button className="trawl-btn" onClick={() => (tutStep < TUTORIAL_STEPS.length - 1 ? setTutStep(tutStep + 1) : closeTutorial())} style={primaryBtn}>
              {tutStep < TUTORIAL_STEPS.length - 1 ? "Next" : tutScan ? "Got it, start scanning" : "Got it"}
            </button>
            {tutStep < TUTORIAL_STEPS.length - 1 && (
              <button onClick={closeTutorial} style={{ marginTop: "10px", background: "none", border: "none", color: MUTED, fontSize: "14px", cursor: "pointer", padding: "6px", fontFamily: FONT }}>Skip</button>
            )}
          </div>
        </div>
      )}
      {banner && (
        <div onClick={() => setBanner("")} style={{ position: "fixed", top: "12px", left: "50%", transform: "translateX(-50%)", zIndex: 60, background: INK, color: "#fff", fontSize: "14px", padding: "10px 16px", borderRadius: "12px", maxWidth: "88%", textAlign: "center", boxShadow: "0 6px 20px rgba(0,0,0,0.25)" }}>
          {banner}
        </div>
      )}
      {DEV_KEY && (
        <div style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", top: 4, zIndex: 50, background: "#111", color: "#fff", fontSize: "11px", fontWeight: 700, letterSpacing: "0.08em", padding: "4px 8px", borderRadius: "6px", opacity: 0.85 }}>
          DEV
        </div>
      )}

      {/* Header */}
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 20, padding: "14px 18px", display: "flex", alignItems: "center", justifyContent: "space-between", pointerEvents: "none", background: (!scanning && !result && !loading && !error && !labelMode) ? "#fff" : "transparent" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", background: cameraOn ? "rgba(255,255,255,0.92)" : "transparent", padding: cameraOn ? "6px 12px" : "0", borderRadius: "999px" }}>
          <span style={{ fontFamily: HEAD, fontWeight: 600, fontSize: "18px", color: INK, letterSpacing: "-0.01em" }}>Trawl</span>
          <Logo size={22} />
        </div>
        {((result && !loading) || labelMode || error) && (
          <button
            className="trawl-btn"
            onClick={reset}
            aria-label="Back"
            style={{ pointerEvents: "auto", display: "flex", alignItems: "center", gap: "4px", background: "#fff", color: INK, border: `1px solid ${LINE}`, boxShadow: "0 2px 8px rgba(16,34,46,0.08)", padding: "8px 14px 8px 10px", borderRadius: "999px", fontSize: "14px", fontWeight: 600, cursor: "pointer", fontFamily: FONT }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
            Back
          </button>
        )}
      </div>

      {/* Camera */}
      <video ref={videoRef} playsInline muted onPlaying={checkTorch} style={{ width: "100%", height: "100%", objectFit: "cover", display: cameraOn ? "block" : "none" }} />

      {/* Landing */}
      {!scanning && !result && !loading && !error && !labelMode && (
        <div className="trawl-rise tl-land" style={{ position: "absolute", inset: 0, display: "flex", overflowY: "auto", zIndex: 10, textAlign: "center", background: "#fff" }}>
          <div className="tl-main">
          <CanCover />
          <div className="tl-side">
          <p className="tl-sub" style={{ color: MUTED, fontSize: "16px", lineHeight: 1.5, margin: "0 0 36px", maxWidth: "300px" }}>
            Scan a barcode to learn how it was caught and what that means for marine life.
          </p>
          <div className="tl-btn" style={{ width: "100%", maxWidth: "320px" }}>
            <button className="trawl-btn" onClick={startScan} style={primaryBtn}>Scan a barcode</button>
          </div>
          {history.length > 0 && (
            <div style={{ width: "100%", maxWidth: "320px", minWidth: 0, marginTop: "26px", textAlign: "left" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                <span style={{ fontSize: "12px", letterSpacing: "0.05em", textTransform: "uppercase", color: MUTED }}>Recent scans</span>
                <button onClick={clearHistory} style={{ background: "none", border: "none", color: MUTED, fontSize: "12px", cursor: "pointer", padding: "4px 0", fontFamily: FONT }}>Clear</button>
              </div>
              <div style={{ display: "grid", gap: "6px", gridTemplateColumns: "minmax(0, 1fr)" }}>
                {history.slice(0, 3).map((h) => {
                  const info = gradeInfo(h.score);
                  return (
                    <button key={h.barcode} className="trawl-btn" onClick={() => openHistory(h)} style={{ display: "flex", alignItems: "center", gap: "12px", background: "#fff", border: `1px solid ${LINE}`, borderRadius: "14px", padding: "11px 14px", cursor: "pointer", textAlign: "left", fontFamily: FONT }}>
                      <span style={{ width: "10px", height: "10px", borderRadius: "50%", background: info.color, flexShrink: 0 }} />
                      <span style={{ minWidth: 0, flex: 1 }}>
                        <span style={{ display: "block", fontSize: "14px", fontWeight: 600, color: INK, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{h.name}</span>
                        <span style={{ display: "block", fontSize: "12px", color: MUTED }}>{info.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          </div>
          </div>
          <p className="tl-foot" style={{ color: "#8a99a5", fontSize: "12px", margin: 0 }}>
            Ratings are estimates based on product data.<br />
            <FooterLinks onHow={openTutorial} />
          </p>
        </div>
      )}

      {/* Viewfinder */}
      {scanning && (
        <div className="trawl-fade" style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: 5, background: "rgba(0,0,0,0.25)" }}>
          <div style={{ width: "260px", height: "170px", position: "relative" }}>
            {[["top", "left"], ["top", "right"], ["bottom", "left"], ["bottom", "right"]].map(([v, h], i) => (
              <div key={i} style={{ position: "absolute", [v]: 0, [h]: 0, width: "30px", height: "30px", borderTop: v === "top" ? "4px solid #fff" : "none", borderBottom: v === "bottom" ? "4px solid #fff" : "none", borderLeft: h === "left" ? "4px solid #fff" : "none", borderRight: h === "right" ? "4px solid #fff" : "none", borderRadius: v === "top" && h === "left" ? "10px 0 0 0" : v === "top" ? "0 10px 0 0" : h === "left" ? "0 0 0 10px" : "0 0 10px 0" }} />
            ))}
            <div className="trawl-scanline" style={{ position: "absolute", left: "8px", right: "8px", height: "2px", background: "rgba(255,255,255,0.9)", borderRadius: "2px", boxShadow: "0 0 8px rgba(255,255,255,0.8)" }} />
          </div>
          {box && (
            <div aria-hidden="true" style={{ position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h, boxSizing: "border-box", border: "3px solid rgba(52,211,111,0.95)", borderRadius: "12px", background: box.locked ? "rgba(52,211,111,0.38)" : "rgba(52,211,111,0.2)", transition: "left .08s linear, top .08s linear, width .08s linear, height .08s linear, background .15s", pointerEvents: "none", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: "26px", fontWeight: 800, textShadow: "0 1px 6px rgba(0,0,0,0.5)" }}>{box.locked ? "✓" : ""}</div>
          )}
          <p style={{ color: "#fff", fontSize: "15px", marginTop: "26px", padding: "0 24px", textAlign: "center", textShadow: "0 1px 6px rgba(0,0,0,0.5)" }}>{hint ? "Trouble reading it? Move back a little, hold steady and avoid glare." : "Point at a seafood barcode"}</p>
          <div style={{ display: "flex", gap: "10px", marginTop: "14px" }}>
            <button className="trawl-btn" onClick={() => setScanning(false)} style={{ background: "rgba(255,255,255,0.92)", color: INK, border: "none", padding: "11px 20px", borderRadius: "999px", fontSize: "14px", fontWeight: 600, cursor: "pointer", fontFamily: FONT }}>Cancel</button>
            {torchSupported && (
              <button className="trawl-btn" onClick={toggleTorch} aria-pressed={torchOn} style={{ color: INK, border: "none", padding: "11px 20px", borderRadius: "999px", fontSize: "14px", fontWeight: 600, cursor: "pointer", fontFamily: FONT, background: torchOn ? "#ffd84d" : "rgba(255,255,255,0.92)", boxShadow: hint && !torchOn ? "0 0 0 3px #ffd84d" : "none" }}>{torchOn ? "Flashlight on" : "Flashlight"}</button>
            )}
          </div>
          <button className="trawl-btn" onClick={() => { setScanning(false); setShowManual(true); }} style={{ marginTop: "14px", background: "none", border: "none", color: "#fff", fontSize: "14px", fontWeight: 600, textDecoration: "underline", cursor: "pointer", fontFamily: FONT, textShadow: "0 1px 6px rgba(0,0,0,0.5)" }}>
            Type the barcode instead
          </button>
        </div>
      )}

      {/* Loading: skeleton of the result sheet */}
      {loading && (
        <div className="trawl-fade" style={{ position: "absolute", inset: 0, zIndex: 15, background: "#f4f8fb", display: "flex", flexDirection: "column" }}>
          <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", paddingTop: "40px" }}>
            <div style={{ textAlign: "center" }} role="status" aria-live="polite">
              <div style={{ fontSize: "17px", fontWeight: 700, marginBottom: "4px" }}>Checking ocean impact</div>
              <div style={{ color: MUTED, fontSize: "14px", maxWidth: "260px", margin: "0 auto" }}>{slow ? "Still working. The server may be waking up, which can take up to 30 seconds." : "Looking up how it was caught"}</div>
            </div>
          </div>
          <div aria-hidden="true" style={{ background: "#fff", borderRadius: "26px 26px 0 0", padding: "14px 20px calc(24px + env(safe-area-inset-bottom))", boxShadow: "0 -10px 40px rgba(16,34,46,0.08)" }}>
            <div style={{ width: "40px", height: "4px", background: LINE, borderRadius: "2px", margin: "0 auto 18px" }} />
            <div className="trawl-skel" style={{ height: "112px", borderRadius: "18px", marginBottom: "14px" }} />
            <div className="trawl-skel" style={{ height: "70px", borderRadius: "16px", marginBottom: "10px" }} />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginBottom: "18px" }}>
              <div className="trawl-skel" style={{ height: "56px" }} />
              <div className="trawl-skel" style={{ height: "56px" }} />
            </div>
            <div className="trawl-skel" style={{ height: "14px", width: "100%", marginBottom: "10px" }} />
            <div className="trawl-skel" style={{ height: "14px", width: "92%", marginBottom: "10px" }} />
            <div className="trawl-skel" style={{ height: "14px", width: "68%", marginBottom: "22px" }} />
            <div className="trawl-skel" style={{ height: "52px", borderRadius: "14px" }} />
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
            <h2 style={{ fontFamily: HEAD, fontSize: "20px", fontWeight: 600, margin: "0 0 8px" }}>New to Trawl</h2>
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
            <div style={{ background: "#e3f3f4", borderRadius: "12px", padding: "11px 14px", marginBottom: "16px", textAlign: "center" }}>
              <span style={{ fontSize: "14px", color: "#0e7c86", fontWeight: 600 }}>🌊 Thank you for helping build our database! We will review your photo.</span>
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
              {result.retry && lastBarcode ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <button className="trawl-btn" onClick={() => handleBarcode(lastBarcode)} style={darkBtn}>Retry</button>
                  <button className="trawl-btn" onClick={reset} style={{ background: "none", border: "none", color: MUTED, fontSize: "14px", fontWeight: 600, cursor: "pointer", fontFamily: FONT }}>Back</button>
                </div>
              ) : result.error === "invalid_barcode" ? (
                <button className="trawl-btn" onClick={scanAnother} style={darkBtn}>Scan again</button>
              ) : (
                <button className="trawl-btn" onClick={reset} style={darkBtn}>Try again</button>
              )}
            </div>
          ) : (
            <>
              {/* Ocean impact hero */}
              <div style={{ background: grade.bg, borderRadius: "18px", padding: "16px 18px", marginBottom: "14px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                  <div style={{ fontSize: "12px", letterSpacing: "0.05em", textTransform: "uppercase", color: MUTED }}>Ocean impact</div>
                  {result.verified ? (
                    <div style={{ fontSize: "11px", fontWeight: 700, color: "#0e7c86", background: "#fff", padding: "3px 9px", borderRadius: "999px", maxWidth: "62%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>✓ Verified{result.verified_source ? ` · ${result.verified_source}` : ""}</div>
                  ) : result.review_status === "pending" ? (
                    <div style={{ fontSize: "11px", fontWeight: 700, color: MUTED, background: "rgba(255,255,255,0.7)", padding: "3px 9px", borderRadius: "999px" }}>Label photo · not yet reviewed</div>
                  ) : (
                    <div style={{ fontSize: "11px", fontWeight: 700, color: MUTED, background: "rgba(255,255,255,0.7)", padding: "3px 9px", borderRadius: "999px" }}>AI estimate</div>
                  )}
                </div>
                <div style={{ fontFamily: HEAD, fontSize: "26px", fontWeight: 600, letterSpacing: "-0.02em", color: grade.color, marginBottom: "12px" }}>{grade.label}</div>
                <div style={{ display: "flex", gap: "5px" }} role="img" aria-label={`Impact level ${grade.level} of 5`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <div key={n} style={{ flex: 1, height: "8px", borderRadius: "4px", background: n <= grade.level ? grade.color : "rgba(16,34,46,0.12)" }} />
                  ))}
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: MUTED, marginTop: "6px" }}>
                  <span>Lower</span><span>Higher</span>
                </div>
              </div>

              {/* How it was caught */}
              <div style={{ border: `1px solid ${LINE}`, borderRadius: "16px", padding: "14px 16px", marginBottom: "10px" }}>
                <div style={{ fontSize: "12px", letterSpacing: "0.05em", textTransform: "uppercase", color: MUTED, marginBottom: "4px" }}>How it was caught</div>
                <div style={{ fontSize: "18px", fontWeight: 700, lineHeight: 1.3, overflowWrap: "anywhere" }}>{result.fishing_method || "Method unknown"}</div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginBottom: "18px" }}>
                <Fact label="Species" value={result.species} />
                <Fact label="Origin" value={result.origin_country} />
                <Fact label="Certifications" value={result.certifications} wide />
                {result.cert_check && (
                  <p style={{ gridColumn: "1 / -1", color: MUTED, fontSize: "12px", lineHeight: 1.5, margin: "-4px 0 0" }}>
                    ✓ Claim checked against public data. {result.cert_check}. This supports the label claim but doesn't prove this exact package is certified.
                  </p>
                )}
              </div>

              {/* Impact */}
              <div style={{ fontSize: "12px", letterSpacing: "0.04em", textTransform: "uppercase", color: MUTED, marginBottom: "6px" }}>What it means for the ocean</div>
              <div style={{ fontSize: "15px", lineHeight: 1.65, color: "#24373f", marginBottom: "18px" }}>
                {result.environmental_impact}
              </div>

              {/* Product */}
              <div style={{ borderTop: `1px solid ${LINE}`, paddingTop: "14px", marginBottom: "14px" }}>
                <div style={{ fontSize: "12px", letterSpacing: "0.05em", textTransform: "uppercase", color: MUTED, marginBottom: "4px" }}>Product</div>
                <div style={{ fontWeight: 600, fontSize: "15px", lineHeight: 1.35, overflowWrap: "anywhere" }}>{result.product_name}</div>
                {result.brand && <div style={{ color: MUTED, fontSize: "14px", marginTop: "2px" }}>{result.brand}</div>}
              </div>

              {/* Confidence note */}
              {result.grade_note && GRADE_NOTES[result.grade_note] && (
                <p style={{ color: INK, fontSize: "13px", lineHeight: 1.5, margin: "0 0 12px", padding: "10px 12px", background: "#fff7ec", border: "1px solid #f1d9b5", borderRadius: "10px" }}>
                  <b>{GRADE_NOTES[result.grade_note][0]}.</b> {GRADE_NOTES[result.grade_note][1]}
                </p>
              )}

              {result.confidence && (
                <div style={{ display: "flex", gap: "10px", alignItems: "flex-start", background: "#f5f8fa", borderRadius: "12px", padding: "12px 14px", marginBottom: "16px" }}>
                  <span style={{ fontSize: "14px" }}>ℹ️</span>
                  <div style={{ fontSize: "13px", lineHeight: 1.5, color: MUTED }}>
                    <b style={{ color: INK, textTransform: "capitalize" }}>{result.confidence} confidence.</b> This impact rating is an AI estimate from the product's details, not an audited score.
                  </div>
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
                <button className="trawl-btn" onClick={() => setShowMethod(true)} style={{ background: "none", border: "none", color: ACCENT, fontSize: "14px", fontWeight: 600, cursor: "pointer", padding: "4px 0", fontFamily: FONT }}>
                  How we rate this →
                </button>
                <button className="trawl-btn" onClick={() => setShowReport(true)} style={{ background: "none", border: "none", color: MUTED, fontSize: "14px", fontWeight: 600, cursor: "pointer", padding: "4px 0", fontFamily: FONT }}>
                  Wrong info?
                </button>
              </div>

              {result.cached && (
                <div style={{ fontSize: "12px", color: "#8a99a5", marginBottom: "12px" }}>
                  ⚡ Instant result · Last updated {result.last_updated?.split("T")[0]}
                </div>
              )}

              {result.scans_remaining != null && result.scans_remaining <= 3 && (
                <p style={{ color: MUTED, fontSize: "13px", margin: "0 0 12px" }}>
                  {result.scans_remaining} free {result.scans_remaining === 1 ? "scan" : "scans"} remaining today.
                </p>
              )}

              <div style={{ display: "flex", gap: "10px" }}>
                <button className="trawl-btn" onClick={shareResult} style={{ ...darkBtn, background: "#eef3f6", color: INK, width: "auto", padding: "16px 22px" }}>{shareMsg || "Share"}</button>
                <button className="trawl-btn" onClick={scanAnother} style={{ ...darkBtn, width: "auto", flex: 1 }}>Scan another</button>
              </div>
            </>
          )}
        </div>
      )}

      {/* How we rate this */}
      {showMethod && (
        <div onClick={() => setShowMethod(false)} style={{ position: "absolute", inset: 0, zIndex: 40, background: "rgba(16,34,46,0.45)", display: "flex", alignItems: "flex-end" }}>
          <div className="trawl-rise" onClick={(e) => e.stopPropagation()} style={{ background: "#fff", width: "100%", borderRadius: "26px 26px 0 0", padding: "14px 20px calc(24px + env(safe-area-inset-bottom))", maxHeight: "88vh", overflowY: "auto" }}>
            <div style={{ width: "40px", height: "4px", background: LINE, borderRadius: "2px", margin: "0 auto 16px" }} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <h2 style={{ fontFamily: HEAD, fontSize: "22px", fontWeight: 600, letterSpacing: "-0.02em", margin: 0 }}>How we rate seafood</h2>
              <button onClick={() => setShowMethod(false)} aria-label="Close" style={{ background: "#f5f8fa", border: "none", width: "34px", height: "34px", borderRadius: "50%", cursor: "pointer", fontSize: "18px", color: MUTED }}>×</button>
            </div>
            <p style={{ color: MUTED, fontSize: "15px", lineHeight: 1.6, margin: "0 0 18px" }}>
              Trawl estimates a product's ocean impact from what we know about it: the species, how it was caught, where it comes from, and any sustainability certifications.
            </p>

            <div style={{ fontSize: "12px", letterSpacing: "0.05em", textTransform: "uppercase", color: MUTED, marginBottom: "8px" }}>The five levels</div>
            <div style={{ display: "grid", gap: "6px", marginBottom: "20px" }}>
              {["A", "B", "C", "D", "F"].map((g) => {
                const info = IMPACT[g];
                return (
                  <div key={g} style={{ display: "flex", alignItems: "center", gap: "12px", background: info.bg, borderRadius: "12px", padding: "10px 12px" }}>
                    <div style={{ display: "flex", gap: "3px", width: "70px", flexShrink: 0 }}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <div key={n} style={{ flex: 1, height: "6px", borderRadius: "3px", background: n <= info.level ? info.color : "rgba(16,34,46,0.12)" }} />
                      ))}
                    </div>
                    <span style={{ fontSize: "14px", fontWeight: 700, color: info.color }}>{info.label}</span>
                  </div>
                );
              })}
            </div>

            <div style={{ fontSize: "12px", letterSpacing: "0.05em", textTransform: "uppercase", color: MUTED, marginBottom: "6px" }}>What we look at</div>
            <ul style={{ margin: "0 0 20px", paddingLeft: "18px", color: "#24373f", fontSize: "15px", lineHeight: 1.65 }}>
              <li><b>How it was caught.</b> Some methods harm other marine life and the seafloor more than others.</li>
              <li><b>The species.</b> Some fish and shellfish are overfished or slow to recover.</li>
              <li><b>Where it's from.</b> Fisheries differ in how well they're managed.</li>
              <li><b>Certifications.</b> Labels like MSC or ASC count when the product shows them.</li>
            </ul>

            <div style={{ fontSize: "12px", letterSpacing: "0.05em", textTransform: "uppercase", color: MUTED, marginBottom: "6px" }}>What to keep in mind</div>
            <div style={{ background: "#f5f8fa", borderRadius: "14px", padding: "14px 16px", fontSize: "14px", lineHeight: 1.65, color: "#24373f" }}>
              Ratings are AI estimates from product details and general fisheries knowledge. They aren't audited, and they don't replace guides like Seafood Watch or the MSC. When the product data doesn't say how or where something was caught, we show "Unknown" and the confidence is lower. Product details come from public databases such as USDA FoodData Central and Open Food Facts, and from photos people contribute.
            </div>
          </div>
        </div>
      )}

      {/* Report a problem */}
      {showReport && (
        <div onClick={closeReport} style={{ position: "absolute", inset: 0, zIndex: 40, background: "rgba(16,34,46,0.45)", display: "flex", alignItems: "flex-end" }}>
          <div className="trawl-rise" onClick={(e) => e.stopPropagation()} style={{ background: "#fff", width: "100%", borderRadius: "26px 26px 0 0", padding: "14px 20px calc(24px + env(safe-area-inset-bottom))", maxHeight: "88vh", overflowY: "auto" }}>
            <div style={{ width: "40px", height: "4px", background: LINE, borderRadius: "2px", margin: "0 auto 16px" }} />
            {reportState === "done" ? (
              <div style={{ textAlign: "center", padding: "10px 0 6px" }}>
                <div style={{ fontSize: "34px", marginBottom: "8px" }}>🌊</div>
                <h2 style={{ fontFamily: HEAD, fontSize: "20px", fontWeight: 600, margin: "0 0 8px" }}>Thanks for the report</h2>
                <p style={{ color: MUTED, fontSize: "15px", lineHeight: 1.6, margin: "0 0 20px" }}>We'll review this product and fix the rating if it's wrong.</p>
                <button className="trawl-btn" onClick={closeReport} style={darkBtn}>Done</button>
              </div>
            ) : (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                  <h2 style={{ fontFamily: HEAD, fontSize: "22px", fontWeight: 600, letterSpacing: "-0.02em", margin: 0 }}>What's wrong?</h2>
                  <button onClick={closeReport} aria-label="Close" style={{ background: "#f5f8fa", border: "none", width: "34px", height: "34px", borderRadius: "50%", cursor: "pointer", fontSize: "18px", color: MUTED }}>×</button>
                </div>
                <p style={{ color: MUTED, fontSize: "14px", lineHeight: 1.5, margin: "0 0 14px" }}>Ratings are AI estimates, so your reports help us correct them.</p>
                <div style={{ display: "grid", gap: "8px", marginBottom: "14px" }}>
                  {[["wrong_species", "Wrong species"], ["wrong_method_origin", "Wrong fishing method or origin"], ["rating_off", "The impact rating seems off"], ["not_seafood", "This isn't a seafood product"], ["other", "Something else"]].map(([key, label]) => (
                    <button key={key} onClick={() => setReportReason(key)} style={{ textAlign: "left", background: reportReason === key ? "#e3f3f4" : "#f5f8fa", border: reportReason === key ? `2px solid ${ACCENT}` : "2px solid transparent", color: INK, padding: "13px 14px", borderRadius: "12px", fontSize: "15px", fontWeight: 600, cursor: "pointer", fontFamily: FONT }}>
                      {label}
                    </button>
                  ))}
                </div>
                <textarea
                  value={reportNote}
                  onChange={(e) => setReportNote(e.target.value.slice(0, 300))}
                  placeholder="Add details (optional)"
                  rows={3}
                  style={{ width: "100%", boxSizing: "border-box", border: `1px solid ${LINE}`, borderRadius: "12px", padding: "12px", fontSize: "15px", fontFamily: FONT, resize: "none", marginBottom: "14px", outline: "none" }}
                />
                {reportState === "error" && (
                  <p style={{ color: "#a23a3a", fontSize: "14px", margin: "0 0 12px" }}>Couldn't send that. Please try again.</p>
                )}
                <button className="trawl-btn" onClick={submitReport} disabled={!reportReason || reportState === "sending"} style={{ ...primaryBtn, opacity: !reportReason || reportState === "sending" ? 0.5 : 1 }}>
                  {reportState === "sending" ? "Sending..." : "Send report"}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Manual barcode entry */}
      {showManual && (
        <div onClick={() => { setShowManual(false); setManualError(""); }} style={{ position: "absolute", inset: 0, zIndex: 40, background: "rgba(16,34,46,0.45)", display: "flex", alignItems: "flex-end" }}>
          <div className="trawl-rise" onClick={(e) => e.stopPropagation()} style={{ background: "#fff", width: "100%", borderRadius: "26px 26px 0 0", padding: "14px 20px calc(24px + env(safe-area-inset-bottom))" }}>
            <div style={{ width: "40px", height: "4px", background: LINE, borderRadius: "2px", margin: "0 auto 16px" }} />
            <h2 style={{ fontFamily: HEAD, fontSize: "22px", fontWeight: 600, letterSpacing: "-0.02em", margin: "0 0 6px" }}>Type the barcode</h2>
            <p style={{ color: MUTED, fontSize: "14px", lineHeight: 1.5, margin: "0 0 14px" }}>Enter the number printed under the barcode.</p>
            <input
              value={manualCode}
              onChange={(e) => { setManualCode(e.target.value.replace(/\D/g, "").slice(0, 14)); setManualError(""); }}
              onKeyDown={(e) => { if (e.key === "Enter") submitManual(); }}
              inputMode="numeric"
              placeholder="e.g. 044400176002"
              aria-label="Barcode number"
              aria-describedby="manual-error"
              autoFocus
              style={{ width: "100%", boxSizing: "border-box", border: `1px solid ${LINE}`, borderRadius: "12px", padding: "14px", fontSize: "18px", letterSpacing: "0.06em", fontFamily: FONT, outline: "none", marginBottom: "8px" }}
            />
            <div id="manual-error" aria-live="polite" style={{ color: "#a23a3a", fontSize: "13px", minHeight: "18px", marginBottom: "10px" }}>{manualError}</div>
            <button className="trawl-btn" onClick={submitManual} style={primaryBtn}>Look up</button>
          </div>
        </div>
      )}
    </div>
  );
}

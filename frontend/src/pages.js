import React from "react";

const UPDATED = "December 25, 2026";
const INK = "#0d2b3e";
const MUTED = "#5b6b78";
const LINE = "#dbe5ec";
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const contact = () => <a href="#/contact" style={{ color: "#0b6fa4" }}>contact form</a>;

const PAGES = {
  contact: { title: "Contact us", body: (api) => <ContactForm api={api} />, noDate: true },
  privacy: {
    title: "Privacy policy",
    body: () => (
      <>
        <p>This page explains what Trawl collects and why. We keep it small on purpose.</p>
        <h3>What we collect</h3>
        <ul>
          <li><b>Barcodes you scan,</b> so we can look up and rate the product.</li>
          <li><b>Your IP address,</b> to count free scans per day and to limit abuse of the report form.</li>
          <li><b>Label photos,</b> only when you choose to photograph a label for a product we don't know. Please don't include people or personal items in the photo. Photos are stored with the product record and may be used to improve the database.</li>
          <li><b>Reports</b> you send about a wrong rating (reason, optional note, barcode).</li>
          <li><b>Purchase records,</b> if you buy the unlock: the Stripe checkout ID and the email you gave Stripe.</li>
        </ul>
        <h3>What stays on your device</h3>
        <p>Your recent scans and your unlock token are saved in your browser's local storage. Clearing your browser data removes them. We don't use advertising cookies or analytics at this time.</p>
        <h3>Camera</h3>
        <p>The camera is used live on your device to read barcodes. Video is not recorded or uploaded. Only a still photo you deliberately take of a label is sent to us.</p>
        <h3>Who processes data for us</h3>
        <ul>
          <li><b>Supabase</b> (database and photo storage), <b>Railway</b> (backend) and <b>Vercel</b> (website hosting).</li>
          <li><b>Anthropic</b> receives product details and label photos so its AI can produce a rating.</li>
          <li><b>Stripe</b> handles payments. Trawl never sees your card number.</li>
          <li>Public barcode and food databases (such as USDA FoodData Central) are used to look up product details.</li>
        </ul>
        <h3>What we don't do</h3>
        <p>We don't sell your data and we don't show ads.</p>
        <h3>Your choices</h3>
        <p>You can ask us to delete a photo you uploaded, a report you sent or your purchase record through the {contact()}. Messages you send there (your email, topic and message) are stored so we can reply. Trawl isn't aimed at children under 13.</p>
        <h3>Changes</h3>
        <p>If this policy changes, we'll update the date at the top. Last updated {UPDATED}.</p>
      </>
    ),
  },
  terms: {
    title: "Terms of use",
    body: () => (
      <>
        <p>By using Trawl you agree to these terms.</p>
        <h3>Ratings are estimates</h3>
        <p>Trawl's ocean impact ratings are AI-generated estimates based on product details and general fisheries knowledge. They are not audited, and they are not a substitute for guides such as Seafood Watch or the MSC. When a product's details don't say how or where it was caught, the rating is marked as low transparency. Don't rely on Trawl for health, allergy or safety decisions.</p>
        <h3>No warranty</h3>
        <p>Trawl is provided "as is", without warranties of any kind. We don't promise it will always be available, accurate or error-free. To the fullest extent the law allows, we aren't liable for any loss arising from your use of Trawl.</p>
        <h3>Free scans and the unlock</h3>
        <p>You get a limited number of free scans per day. The unlock is a one-time payment of $5 that removes the daily limit for the browser where you claim it. It isn't a subscription and doesn't renew. We may change pricing for future buyers.</p>
        <h3>Refunds</h3>
        <p>If Trawl isn't working for you, send us a message through the {contact()} within 7 days of purchase for a full refund.</p>
        <h3>Using Trawl fairly</h3>
        <ul>
          <li>Don't misuse the service, overload it or access it with automated tools without permission.</li>
          <li>Only upload photos you have the right to share, and nothing unlawful or showing people.</li>
        </ul>
        <h3>Data and trademarks</h3>
        <p>Product details come from public databases and from people who contribute photos. Brand and product names belong to their owners, and their use here doesn't imply endorsement.</p>
        <h3>Changes</h3>
        <p>We may update these terms. Continuing to use Trawl after a change means you accept the new terms. Last updated {UPDATED}.</p>
      </>
    ),
  },
};

const TOPICS = ["General", "Database access", "Billing or refund", "Data removal", "Report a problem"];

function ContactForm({ api }) {
  const [topic, setTopic] = React.useState("General");
  const [email, setEmail] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [website, setWebsite] = React.useState("");
  const [state, setState] = React.useState("idle"); // idle | sending | done
  const [err, setErr] = React.useState("");

  async function send(e) {
    e.preventDefault();
    setErr("");
    setState("sending");
    try {
      const res = await fetch(`${api}/contact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, email, message, website })
      });
      const d = await res.json();
      if (d.ok) setState("done");
      else { setErr(d.message || "Something went wrong. Please try again."); setState("idle"); }
    } catch (ex) {
      setErr("Couldn't send your message. Please try again.");
      setState("idle");
    }
  }

  const field = { width: "100%", boxSizing: "border-box", padding: "12px 14px", border: `1px solid ${LINE}`, borderRadius: "12px", fontSize: "16px", fontFamily: FONT, color: INK, background: "#fff", marginBottom: "12px" };
  if (state === "done") {
    return <p style={{ fontSize: "16px", lineHeight: 1.6 }}><b>Thanks, your message is in.</b> We'll reply to {email} as soon as we can.</p>;
  }
  return (
    <form onSubmit={send}>
      <p>Questions, database access requests, refunds or problems: send us a message and we'll reply by email.</p>
      <label style={{ fontSize: "13px", color: MUTED }}>Topic</label>
      <select value={topic} onChange={(e) => setTopic(e.target.value)} style={field}>
        {TOPICS.map((t) => <option key={t}>{t}</option>)}
      </select>
      <label style={{ fontSize: "13px", color: MUTED }}>Your email (so we can reply)</label>
      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={200} autoComplete="email" style={field} />
      <label style={{ fontSize: "13px", color: MUTED }}>Message</label>
      <textarea value={message} onChange={(e) => setMessage(e.target.value)} required minLength={10} maxLength={2000} rows={6} style={{ ...field, resize: "vertical" }} />
      <input type="text" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", height: 0, width: 0, opacity: 0 }} />
      {err && <p style={{ color: "#a33b20", fontSize: "14px" }}>{err}</p>}
      <button type="submit" disabled={state === "sending"} style={{ background: "#0b6fa4", color: "#fff", border: "none", padding: "14px 24px", borderRadius: "14px", fontSize: "16px", fontWeight: 700, cursor: "pointer", fontFamily: FONT, width: "100%", opacity: state === "sending" ? 0.7 : 1 }}>
        {state === "sending" ? "Sending…" : "Send message"}
      </button>
    </form>
  );
}

export function pageFromHash(hash) {
  const key = (hash || "").replace(/^#\/?/, "");
  return PAGES[key] ? key : null;
}

export function FooterLinks({ onHow }) {
  const a = { color: "#8a99a5", textDecoration: "underline" };
  return (
    <span>
      {onHow && <><button onClick={onHow} style={{ ...a, background: "none", border: "none", padding: 0, font: "inherit", cursor: "pointer" }}>How it works</button> · </>}
      <a href="#/privacy" style={a}>Privacy</a> · <a href="#/terms" style={a}>Terms</a> · <a href="#/contact" style={a}>Contact</a>
    </span>
  );
}

export function StaticPage({ page, api }) {
  const p = PAGES[page];
  if (!p) return null;
  return (
    <div style={{ minHeight: "100vh", background: "#f4f8fb", fontFamily: FONT, color: INK }}>
      <style>{`.trawl-page h3{font-size:16px;margin:22px 0 6px}.trawl-page p,.trawl-page li{font-size:15px;line-height:1.6;color:${INK}}.trawl-page ul{padding-left:20px;margin:6px 0}`}</style>
      <div style={{ maxWidth: "640px", margin: "0 auto", padding: "20px 20px 60px" }}>
        <a href="#/" style={{ display: "inline-block", color: "#0b6fa4", fontWeight: 600, fontSize: "14px", textDecoration: "none", padding: "8px 0" }}>← Back to Trawl</a>
        <div className="trawl-page" style={{ background: "#fff", border: `1px solid ${LINE}`, borderRadius: "18px", padding: "8px 22px 24px", marginTop: "8px" }}>
          <h1 style={{ fontSize: "26px", letterSpacing: "-0.02em", margin: "18px 0 4px" }}>{p.title}</h1>
          {!p.noDate && <div style={{ color: MUTED, fontSize: "13px", marginBottom: "10px" }}>Last updated {UPDATED}</div>}
          {p.body(api)}
        </div>
      </div>
    </div>
  );
}

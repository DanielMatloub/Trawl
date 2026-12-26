import React from "react";

const UPDATED = "December 25, 2026";
const INK = "#0d2b3e";
const MUTED = "#5b6b78";
const LINE = "#dbe5ec";
const FONT = "'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const HEAD = "'Fraunces', Georgia, 'Times New Roman', serif";

const contact = () => <a href="#/contact" style={{ color: "#0b6fa4" }}>contact form</a>;

const PAGES = {
  contact: { title: "Contact us", body: (api) => <ContactForm api={api} />, noDate: true },
  about: {
    title: "About Trawl",
    noDate: true,
    body: () => (
      <>
        <p>Most seafood labels tell you the price and the brand, but not what the fish cost the ocean. Trawl lets you scan a barcode at the store and see, in plain language, how a product was probably caught or farmed and what that means for marine life.</p>
        <h3>What we are trying to do</h3>
        <ul>
          <li>Make the ocean impact of seafood easy to see in the few seconds you have at the counter.</li>
          <li>Show how sure we are. Every rating says whether it is an estimate, and low ratings come with the reason.</li>
          <li>Check certification claims against public data instead of just repeating them.</li>
        </ul>
        <h3>What Trawl is not</h3>
        <ul>
          <li>It is not an official rating. We are not Seafood Watch, the Marine Stewardship Council or any government agency.</li>
          <li>It does not know what is in your exact package. A barcode rarely says which boat caught the fish.</li>
          <li>It is an independent project, and it will be wrong sometimes.</li>
        </ul>
        <h3>Help us get better</h3>
        <p>If a rating looks wrong, use the "Wrong info?" button on the result, or <a href="#/contact" style={{ color: "#0b6fa4" }}>send us a message</a>. Corrections are how the database improves. To see exactly how a rating is calculated, read <a href="#/how-we-rate" style={{ color: "#0b6fa4" }}>how we rate</a>.</p>
      </>
    ),
  },
  "how-we-rate": {
    title: "How we rate",
    noDate: true,
    body: () => (
      <>
        <p>Every product gets one of five levels, from low impact to very high impact. The level comes from fixed rules, so the same facts always give the same level.</p>
        <h3>Step 1: collect the facts</h3>
        <p>We read the product data (name, brand and ingredients) and record only facts: the species, whether it is wild or farmed, the catch or farming method, the country of origin and any certification it names. An AI model helps read that text, but it does not choose the rating. Where the data doesn't say, we record "unknown" rather than guess.</p>
        <h3>Step 2: score the facts</h3>
        <ul>
          <li><b>How it was caught or farmed</b> counts the most (up to 38 points). Pole and line, trap, and farmed shellfish score best. Bottom trawls and dredges score lowest.</li>
          <li><b>Health of the species</b> (up to 35 points). Healthy stocks score highest. Vulnerable or endangered species score zero.</li>
          <li><b>Certification</b> (up to 20 points). MSC or ASC adds 20 points and BAP adds 10, but only when the product data names it.</li>
          <li><b>Origin</b> (10 points) when the product comes from a region with strong fishery management, such as the US, Norway or New Zealand.</li>
        </ul>
        <p>The total maps to a level: 75 or more is low impact, 55 to 74 is low to moderate, 35 to 54 is moderate, 15 to 34 is high, and under 15 is very high.</p>
        <h3>Some rules override the score</h3>
        <ul>
          <li>Sharks, bluefin tuna, orange roughy and eel are always rated very high impact.</li>
          <li>A vulnerable or endangered species can never rate better than high impact.</li>
          <li>Farmed products are not penalized for the wild stock status of their species, since it doesn't apply.</li>
        </ul>
        <h3>When the data is thin</h3>
        <p>If a product doesn't say how it was caught or where it came from, we rate it high impact and mark the reason. That isn't a finding that the product is bad. It means the label gives you nothing to rely on. For a few species that are almost always caught one way (such as pollock), we assume the usual method and say that we did.</p>
        <h3>Checking certification claims</h3>
        <p>When a product names MSC or ASC, we compare the claim with the public lists of certified fisheries and farms. A match is labeled "Claim checked". Certification applies to fisheries and farms, not to individual barcodes, so a match supports the label claim but doesn't prove that your exact package is certified.</p>
        <h3>Limits</h3>
        <ul>
          <li>Ratings are estimates based on product data and general sustainability principles, not an official assessment.</li>
          <li>Fisheries and stocks change, and our data can be out of date.</li>
          <li>Tell us when something is wrong. We review reports and correct the database.</li>
        </ul>
      </>
    ),
  },
  data: {
    title: "Database access",
    noDate: true,
    body: () => (
      <>
        <p>Trawl rates packaged seafood by barcode. If you are a researcher, journalist, nonprofit or company and want to use those ratings, you can ask for access. We handle requests one at a time.</p>
        <h3>What is in the database</h3>
        <p>Roughly 16,000 seafood products. Product names and brands come from public product data such as USDA FoodData Central. For each product we record:</p>
        <ul>
          <li>Species, and whether it is wild or farmed</li>
          <li>Catch or farming method and country of origin, when the data states them</li>
          <li>Any certification named in the product data, and whether we could match it to public certification lists</li>
          <li>Our ocean impact level and, when it is low because the data is thin, the reason</li>
        </ul>
        <h3>What we share</h3>
        <p>Trawl's ratings and the facts behind them, per barcode. We do not hand out the underlying certification lists from other organizations, label photos that people uploaded, or anything from reports and messages sent to us.</p>
        <h3>Conditions of use</h3>
        <ul>
          <li>Credit "Trawl" wherever you show the ratings.</li>
          <li>Don't present them as an official or scientific assessment. They are estimates built from product data.</li>
          <li>Don't resell the data or pass it on in bulk to others.</li>
          <li>We may decline or end access at any time, and we make no promise about timing, price or format.</li>
        </ul>
        <h3>How to ask</h3>
        <p>Use the contact form and tell us who you are, what you want to use the data for, and roughly which products or species you need. We will reply when we can.</p>
        <p><a href="#/contact?topic=Database%20access" style={{ color: "#0b6fa4", fontWeight: 600 }}>Request access</a></p>
      </>
    ),
  },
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
  const [topic, setTopic] = React.useState(() => {
    const m = /[?&]topic=([^&]+)/.exec(window.location.hash || "");
    const t = m ? decodeURIComponent(m[1]) : "";
    return TOPICS.includes(t) ? t : "General";
  });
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
  const key = (hash || "").replace(/^#\/?/, "").split("?")[0];
  return PAGES[key] ? key : null;
}

export function FooterLinks({ onHow }) {
  const a = { color: "#8a99a5", textDecoration: "underline" };
  return (
    <span>
      {onHow && <><button onClick={onHow} style={{ ...a, background: "none", border: "none", padding: 0, font: "inherit", cursor: "pointer" }}>How it works</button> · </>}
      <a href="#/how-we-rate" style={a}>How we rate</a> · <a href="#/about" style={a}>About</a> · <a href="#/data" style={a}>Data</a> · <a href="#/privacy" style={a}>Privacy</a> · <a href="#/terms" style={a}>Terms</a> · <a href="#/contact" style={a}>Contact</a>
    </span>
  );
}

export function StaticPage({ page, api }) {
  const p = PAGES[page];
  if (!p) return null;
  return (
    <div style={{ minHeight: "100vh", background: "#f4f8fb", fontFamily: FONT, color: INK }}>
      <style>{`.trawl-page h3{font-family:${HEAD};font-weight:600;font-size:18px;margin:22px 0 6px}.trawl-page p,.trawl-page li{font-size:15px;line-height:1.6;color:${INK}}.trawl-page ul{padding-left:20px;margin:6px 0}`}</style>
      <div style={{ maxWidth: "640px", margin: "0 auto", padding: "20px 20px 60px" }}>
        <a href="#/" style={{ display: "inline-block", color: "#0b6fa4", fontWeight: 600, fontSize: "14px", textDecoration: "none", padding: "8px 0" }}>← Back to Trawl</a>
        <div className="trawl-page" style={{ background: "#fff", border: `1px solid ${LINE}`, borderRadius: "18px", padding: "8px 22px 24px", marginTop: "8px" }}>
          <h1 style={{ fontFamily: HEAD, fontWeight: 600, fontSize: "28px", letterSpacing: "-0.02em", margin: "18px 0 4px" }}>{p.title}</h1>
          {!p.noDate && <div style={{ color: MUTED, fontSize: "13px", marginBottom: "10px" }}>Last updated {UPDATED}</div>}
          {p.body(api)}
        </div>
      </div>
    </div>
  );
}

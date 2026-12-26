// Barcode helpers: check-digit validation and normalizing scanner output.
// Retail codes only: EAN-8, UPC-E (8 digits), UPC-A (12), EAN-13 (13), GTIN-14.

function gtinCheckOk(digits) {
  // Weights 3,1,3,1... starting from the digit next to the check digit.
  let sum = 0;
  for (let i = digits.length - 2, w = 3; i >= 0; i--, w = 4 - w) {
    sum += Number(digits[i]) * w;
  }
  return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
}

// Expand an 8-digit UPC-E into its 12-digit UPC-A form (null if it can't be one).
export function expandUpcE(code) {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const n = code[0];
  const d = code.slice(1, 7);
  const c = code[7];
  const last = d[5];
  let body;
  if ("012".includes(last)) body = d.slice(0, 2) + last + "0000" + d.slice(2, 5);
  else if (last === "3") body = d.slice(0, 3) + "00000" + d.slice(3, 5);
  else if (last === "4") body = d.slice(0, 4) + "00000" + d[4];
  else body = d.slice(0, 5) + "0000" + last;
  return n + body + c;
}

// Returns { valid, code }. `code` is the form to look up (UPC-E becomes UPC-A).
export function normalizeBarcode(raw) {
  const digits = String(raw == null ? "" : raw).replace(/\D/g, "");
  if (digits.length === 8) {
    if (gtinCheckOk(digits)) return { valid: true, code: digits };
    const a = expandUpcE(digits);
    if (a && gtinCheckOk(a)) return { valid: true, code: a };
    return { valid: false, code: digits };
  }
  if ([12, 13, 14].includes(digits.length) && gtinCheckOk(digits)) {
    return { valid: true, code: digits };
  }
  return { valid: false, code: digits };
}

export function isValidBarcode(raw) {
  return normalizeBarcode(raw).valid;
}

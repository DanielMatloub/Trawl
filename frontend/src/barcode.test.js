import { normalizeBarcode, isValidBarcode, expandUpcE } from "./barcode";

test("accepts valid UPC-A, EAN-13 and EAN-8", () => {
  expect(isValidBarcode("036000291452")).toBe(true);
  expect(isValidBarcode("4006381333931")).toBe(true);
  expect(isValidBarcode("96385074")).toBe(true);
});

test("rejects a code with one wrong digit or a bad length", () => {
  expect(isValidBarcode("036000291453")).toBe(false);
  expect(isValidBarcode("4006381333932")).toBe(false);
  expect(isValidBarcode("1234567")).toBe(false);
  expect(isValidBarcode("")).toBe(false);
  expect(isValidBarcode(null)).toBe(false);
});

test("expands UPC-E to UPC-A and looks that up", () => {
  expect(expandUpcE("04252614")).toBe("042100005264");
  expect(normalizeBarcode("04252614")).toEqual({ valid: true, code: "042100005264" });
});

test("ignores non-digits such as spaces from manual entry", () => {
  expect(normalizeBarcode("0 36000 29145 2")).toEqual({ valid: true, code: "036000291452" });
});

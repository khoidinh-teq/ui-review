import test from "node:test";
import assert from "node:assert/strict";
import { savedUrl, assertLocal } from "../scripts/lib/config.mjs";

const saved = (s) => savedUrl(`http://localhost:3000${s}`);
test("plain addresses are kept", () => {
  for (const s of ["/", "/orders", "/orders/12", "/orders?tab=open&page=2", "/user-settings/notification-preferences", "/orders?empty="]) assert.equal(saved(s), s);
});
test("ids in the path are masked", () => {
  assert.equal(saved("/orders/1234567"), "/orders/<id>");
  assert.equal(saved("/invite/8f14e45f-ceea-467f-a0e6-1a2b3c4d5e6f"), "/invite/<id>");
  assert.equal(saved("/u/cjld2cjxh0000qzrmn831i7rn/edit"), "/u/<id>/edit");
  assert.equal(saved("/u/someone%40example.com"), "/u/<id>");
});
test("secrets and personal data in the query are masked", () => {
  assert.equal(saved("/a?token=abcdef&tab=open"), "/a?token=<token>&tab=open");
  assert.equal(saved("/a?accessToken=abc&otp=1234"), "/a?accessToken=<accessToken>&otp=<otp>");
  assert.equal(saved("/a?q=someone%40example.com"), "/a?q=<q>");
  assert.equal(saved("/a?x=eyJhbGciOiJIUzI1NiJ9"), "/a?x=<x>");
});
test("a masked address is recognised as incomplete", () => assert.match(new URL(saved("/a?token=abc"), "http://localhost").href, /<|%3C/i));
test("only local addresses are opened", () => {
  assert.throws(() => assertLocal("https://example.com"));
  assert.doesNotThrow(() => assertLocal("http://app.localhost:3000/"));
});

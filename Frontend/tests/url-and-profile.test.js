import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { safeExternalUrl } from "../src/utils/url.js";

test("safeExternalUrl allows only http and https URLs", () => {
  assert.equal(safeExternalUrl("https://www.themoviedb.org/movie/27205"), "https://www.themoviedb.org/movie/27205");
  assert.equal(safeExternalUrl("http://example.com/film"), "http://example.com/film");
  assert.equal(safeExternalUrl("javascript:alert(1)"), "");
  assert.equal(safeExternalUrl("data:text/html,<script>alert(1)</script>"), "");
  assert.equal(safeExternalUrl("ftp://example.com/file"), "");
  assert.equal(safeExternalUrl("not a url"), "");
  assert.equal(safeExternalUrl(null), "");
});

test("ProfilePage phone pattern compiles in Unicode Sets (/v) mode", () => {
  const source = fs.readFileSync(path.resolve("src/pages/ProfilePage.jsx"), "utf8");
  const match = source.match(/pattern="([^"]+)"/);
  assert.ok(match, "Expected pattern attribute on phone input");
  const regex = new RegExp(`^(?:${match[1]})$`, "v");
  assert.equal(regex.test("+1 (555) 123-4567"), true);
  assert.equal(regex.test("9876543210"), true);
  assert.equal(regex.test("abc-not-a-phone"), false);
  assert.equal(regex.test("-------"), false);
});

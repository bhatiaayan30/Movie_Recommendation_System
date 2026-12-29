import assert from "node:assert/strict";
import test from "node:test";
import { getUserInitial } from "../src/utils/user.js";

test("getUserInitial returns the uppercased first letter of the first name", () => {
  assert.equal(getUserInitial("Ayan Bhatia"), "A");
  assert.equal(getUserInitial("  maya lin  "), "M");
  assert.equal(getUserInitial("élodie laurent"), "É");
  assert.equal(getUserInitial('"Sam" Rivera'), "S");
  assert.equal(getUserInitial("42club"), "4");
});

test("getUserInitial falls back to email and returns empty string when blank", () => {
  assert.equal(getUserInitial("", "john.doe@example.com"), "J");
  assert.equal(getUserInitial("   ", "zoe@example.com"), "Z");
  assert.equal(getUserInitial("", ""), "");
  assert.equal(getUserInitial(null, undefined), "");
});

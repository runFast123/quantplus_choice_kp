// Unit tests for the attempt-limit keys and limits (ADR-079):  npm run test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { AUTH_LIMITS, LIMIT_MESSAGE, rateBucket } from "./rate-limit";

test("the key never contains the email or the address", () => {
  const email = "asha.rao@example.com";
  const ip = "203.0.113.7";
  const a = rateBucket("signIn", "email", email, "pepper");
  const b = rateBucket("signIn", "ip", ip, "pepper");
  assert.ok(!a.includes("asha") && !a.includes("example"));
  assert.ok(!b.includes("203.0.113"));
  assert.match(a, /^signIn:email:[0-9a-f]{40}$/);
  assert.ok(a.length <= 128, "fits the database's limit");
});

test("the same person gets the same key; case and spaces don't change it", () => {
  assert.equal(rateBucket("signIn", "email", " Asha@Example.com ", "p"), rateBucket("signIn", "email", "asha@example.com", "p"));
});

test("each form, each kind and each server secret has its own count", () => {
  const v = "asha@example.com";
  const keys = new Set([
    rateBucket("signIn", "email", v, "p"),
    rateBucket("signUp", "email", v, "p"),
    rateBucket("email", "email", v, "p"),
    rateBucket("signIn", "ip", v, "p"),
    rateBucket("signIn", "email", v, "other"),
  ]);
  assert.equal(keys.size, 5);
});

test("limits are sane and every form has a message", () => {
  for (const [action, l] of Object.entries(AUTH_LIMITS)) {
    assert.ok(l.perEmail.max >= 3 && l.perIp.max >= l.perEmail.max, action);
    assert.ok(l.perEmail.windowSeconds <= 86400 && l.perIp.windowSeconds <= 86400, action);
    assert.ok(LIMIT_MESSAGE[action as keyof typeof LIMIT_MESSAGE].startsWith("Too many"), action);
  }
});

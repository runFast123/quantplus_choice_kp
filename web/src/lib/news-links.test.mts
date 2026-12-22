import assert from "node:assert/strict";
import { test } from "node:test";
import { linksToRead, uniqueNewest } from "./news-links";

const rows = (...ids: number[]) => ids.map((id) => ({ id }));

test("one stock reads exactly the headlines it needs; several read more, never past the row cap", () => {
  assert.equal(linksToRead(12, 1), 12);
  assert.equal(linksToRead(6, 4), 18);
  assert.equal(linksToRead(500, 2), 1000);
});

test("an article shared by two stocks shows once, in order", () => {
  assert.deepEqual(uniqueNewest(rows(9, 9, 8, 7, 7), 3, 9), rows(9, 8, 7));
});

test("a stock with few headlines returns them all", () => {
  assert.deepEqual(uniqueNewest(rows(5, 4), 12, 12), rows(5, 4));
  assert.deepEqual(uniqueNewest([], 12, 12), []);
});

test("repeats that use up the read ask for the full feed instead of a short list", () => {
  assert.equal(uniqueNewest(rows(3, 3, 3, 2, 2, 2), 3, 6), null);
});

import { describe, expect, test } from "bun:test";
import { createSseLineReader, parseSseLine } from "../src/lib/sse";

const encoder = new TextEncoder();

describe("createSseLineReader", () => {
  test("emits complete lines regardless of chunk boundaries", () => {
    const reader = createSseLineReader();

    expect(reader.push(encoder.encode("data: hel"))).toEqual([]);
    expect(reader.push(encoder.encode("lo\n\ndata: world\n"))).toEqual([
      "data: hello",
      "",
      "data: world",
    ]);
    expect(reader.push(encoder.encode("tail"))).toEqual([]);
    expect(reader.flush()).toEqual(["tail"]);
  });

  test("keeps multi-byte UTF-8 characters split across chunks intact", () => {
    const reader = createSseLineReader();
    const bytes = encoder.encode("data: héllo\n");

    expect(reader.push(bytes.slice(0, 7))).toEqual([]); // splits inside "é"
    const lines = reader.push(bytes.slice(7));
    expect(lines).toEqual(["data: héllo"]);
  });

  test("does not emit anything for an empty flush", () => {
    const reader = createSseLineReader();
    expect(reader.push(encoder.encode("line\n"))).toEqual(["line"]);
    expect(reader.flush()).toEqual([]);
  });
});

describe("parseSseLine", () => {
  test("parses data and event fields", () => {
    expect(parseSseLine("data: [DONE]")).toEqual({ field: "data", value: "[DONE]" });
    expect(parseSseLine("event: message_start")).toEqual({
      field: "event",
      value: "message_start",
    });
  });

  test("supports fields without a value and without a space", () => {
    expect(parseSseLine("data")).toEqual({ field: "data", value: "" });
    expect(parseSseLine("data:x")).toEqual({ field: "data", value: "x" });
  });

  test("ignores blank lines and comments", () => {
    expect(parseSseLine("")).toBeNull();
    expect(parseSseLine(": keep-alive")).toBeNull();
  });
});

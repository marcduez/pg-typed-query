import { describe, expect, it } from "vitest"
import { toPascalCase } from "./to-pascal-case.ts"

describe("toPascalCase", () => {
  it.each([
    { input: "foo", expected: "Foo" },
    { input: "fooBar", expected: "FooBar" },
    { input: "foo_bar", expected: "FooBar" },
    { input: "foo-bar", expected: "FooBar" },
    { input: "foo bar", expected: "FooBar" },
    { input: "foo bar baz", expected: "FooBarBaz" },
  ])("returns $expected when given $input", ({ input, expected }) => {
    expect(toPascalCase(input)).toBe(expected)
  })
})

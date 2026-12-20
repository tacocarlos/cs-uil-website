import { describe, expect, test } from "bun:test";
import { websiteUrl } from "./config";

describe("websiteUrl", () => {
    test("unset turns rooms off quietly", () => {
        expect(websiteUrl(undefined)).toEqual({});
        expect(websiteUrl("  ")).toEqual({});
    });

    test("keeps a full URL, minus trailing slashes and spaces", () => {
        expect(websiteUrl("https://uil.example.com")).toEqual({
            url: "https://uil.example.com",
        });
        expect(websiteUrl(" https://uil.example.com/ \n")).toEqual({
            url: "https://uil.example.com",
        });
        expect(websiteUrl("http://localhost:3000/base/")).toEqual({
            url: "http://localhost:3000/base",
        });
    });

    test("explains a bare hostname or a quoted value", () => {
        expect(websiteUrl("uil.example.com").problem).toContain(
            '"uil.example.com"',
        );
        expect(websiteUrl('"https://uil.example.com"').problem).toContain(
            "full URL",
        );
    });

    test("rejects other schemes", () => {
        expect(websiteUrl("ftp://uil.example.com").problem).toContain(
            "https://",
        );
    });
});

import { describe, expect, it } from "vitest";
import { filterFromSearchParams } from "@/lib/filters/workout-filter";
import { fromSearch, toSearch } from "@/lib/search-params";

describe("search params", () => {
  it("keeps empty values and puts the values of a repeated name together", () => {
    const search = "q=&people=kyle&status=done&people=jessica&tag.body_focus=core%2Cupper-body";
    expect(toSearch(fromSearch(new URLSearchParams(search)))).toBe(
      "q=&people=kyle&people=jessica&status=done&tag.body_focus=core%2Cupper-body",
    );
    expect(toSearch({ q: undefined })).toBe("");
  });

  it("reads single values as strings, so comma lists still split", () => {
    const params = fromSearch(new URLSearchParams("durations=10,20&people=kyle&people=jessica"));
    expect(params).toEqual({ durations: "10,20", people: ["kyle", "jessica"] });
    expect(filterFromSearchParams(params)).toEqual({ durations: [10, 20], people: ["kyle", "jessica"] });
  });
});

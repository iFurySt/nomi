import { describe, it, expect } from "vitest";
import { temperatureProgram } from "@nomi/core";
import { readLearningState, saveLearningState } from "./learning";
const memory = () => {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
};
describe("DIL progress", () => {
  it("separates scopes and invalidates state when the source changes", () => {
    const store = memory(),
      p = temperatureProgram;
    expect(saveLearningState(store, "a", p, { temperature: 2 })).toBe("");
    expect(readLearningState(store, "a", p).state).toEqual({ temperature: 2 });
    expect(readLearningState(store, "b", p).state).toEqual({});
    expect(readLearningState(store, "a", { source: "<card/>" }).state).toEqual(
      {},
    );
    const key = [...store.values.keys()][0];
    expect(key).not.toContain(p.source);
    store.setItem(key, "broken");
    expect(readLearningState(store, "a", p).error).toBeTruthy();
    expect(store.getItem(key)).toBe("broken");
    expect(
      saveLearningState(
        {
          ...store,
          setItem() {
            throw Error();
          },
        },
        "a",
        p,
        {},
      ),
    ).toBeTruthy();
  });
});

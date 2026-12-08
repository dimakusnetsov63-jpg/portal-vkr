import { describe, expect, it } from "vitest";
import { projectRateKey } from "./vacancyRateKey";

describe("projectRateKey", () => {
  it("matches explicit project aliases", () => {
    expect(projectRateKey("Бургер Кинг")).toBe(projectRateKey("Бургер кинг Россия"));
    expect(projectRateKey("Кранчи Дрим")).toBe(projectRateKey("ДонатсКофе"));
    expect(projectRateKey("Газпромнефть")).toBe(projectRateKey("Газпром"));
  });
  it("keeps rotation and regular projects distinct", () => {
    expect(projectRateKey("Самокат ")).not.toBe(projectRateKey("Самокат Вахта"));
    expect(projectRateKey("Яндекс Лавка")).not.toBe(projectRateKey("Яндекс Лавка Вахта"));
    expect(projectRateKey("Ростикс Артрест")).not.toBe(projectRateKey("Ростикс Ситирест"));
  });
});

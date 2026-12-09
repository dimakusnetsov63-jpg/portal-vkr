import {describe,it,expect} from "vitest";
import {cityOptionsFrom,searchCityOptions} from "./cityOptions";
describe("city filter",()=>{
  it("uses every distinct nonempty city in actual rows",()=>expect(cityOptionsFrom(["Москва","Тула","Москва"," ","Казань"])).toEqual(["Казань","Москва","Тула"]));
  it("searches case insensitively and prefers prefixes",()=>expect(searchCityOptions(["Великий Новгород","Нижний Новгород","Новгородская область"],"НОВГ")).toEqual(["Новгородская область","Великий Новгород","Нижний Новгород"]));
  it("matches е and ё but keeps the original value for exact filtering",()=>expect(searchCityOptions(["Орёл","Тула"],"орел")).toEqual(["Орёл"]));
  it("returns no invented cities",()=>expect(searchCityOptions(["Москва"],"Казань")).toEqual([]));
  it("does not cap the underlying options",()=>expect(cityOptionsFrom(Array.from({length:510},(_,i)=>"Город "+i))).toHaveLength(510));
});

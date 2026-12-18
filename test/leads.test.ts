import { describe, expect, it } from "vitest";
import { leadsFromSheets, phonesIn } from "../shared/leads";

const head = ["Source Row", "Date", "Name", "Designation", "Business", "City", "Country", "Email1", "Contact1", "Contact2", "Tags", "Final Category"];

describe("lead spreadsheet", () => {
  it("reads numbers however they were typed, and nothing else", () => {
    expect(phonesIn("'+919820089928")).toEqual(["+919820089928"]);
    expect(phonesIn("917880001525.0")).toEqual(["917880001525"]);
    expect(phonesIn("9925048120, 9824245587")).toEqual(["9925048120", "9824245587"]);
    expect(phonesIn("2026-08-21 00:00:00")).toEqual([]);
    expect(phonesIn("NH-44, Naina Garh Square")).toEqual([]);
  });

  it("merges rows of one company and finds details in the wrong columns", () => {
    const { leads, rows } = leadsFromSheets([
      {
        name: "MICE",
        rows: [
          head,
          ["12", "46200", "Asha Roy", "Director", "Kite Destinations", "City Not Available", "2026-08-21 00:00:00", "", "'+919820089928", "sales@kite.in", "https://kite.in", "MICE"],
          ["13", "", "Ravi Sen", "", "KITE DESTINATIONS", "Pune", "India", "", "9820089928", "", "", "MICE"],
        ],
      },
    ]);
    expect(rows).toBe(2);
    expect(leads).toHaveLength(1);
    expect(leads[0]).toMatchObject({ company: "Kite Destinations", phones: ["+919820089928"], emails: ["sales@kite.in"], website: "https://kite.in", city: "Pune", country: "India", category: "MICE" });
    expect(leads[0].people.map((p) => p.name)).toEqual(["Asha Roy", "Ravi Sen"]);
  });
});
